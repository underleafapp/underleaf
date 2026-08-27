import { describe, it, expect, vi, beforeEach } from "vitest"

type MockKind = "typst" | "validation" | "timeout" | "no-output" | "internal" | "engine"
type MockDiagnostic = { severity: "error" | "warning" | "info"; message: string; range?: string; package?: string }

vi.mock("./typst", () => {
  class CompileError extends Error {
    kind: MockKind
    diagnostics: MockDiagnostic[]
    elapsedMs: number
    details?: string
    initWaitMs?: number
    engineWasReady?: boolean

    constructor(
      message: string,
      opts: {
        kind?: MockKind
        diagnostics?: MockDiagnostic[]
        elapsedMs?: number
        details?: string
        initWaitMs?: number
        engineWasReady?: boolean
      } = {},
    ) {
      super(message)
      this.name = "CompileError"
      this.kind = opts.kind ?? "internal"
      this.diagnostics = opts.diagnostics ?? []
      this.elapsedMs = opts.elapsedMs ?? 0
      this.details = opts.details
      this.initWaitMs = opts.initWaitMs
      this.engineWasReady = opts.engineWasReady
    }
  }
  return { CompileError }
})

vi.mock("./client-logger", () => ({
  logger: { error: vi.fn() },
}))

vi.mock("./report-error", () => ({
  captureSentryExceptionDeferred: vi.fn(),
}))

const mockAnalytics = vi.hoisted(() => ({ compileFailed: vi.fn() }))

vi.mock("./analytics", () => ({ Analytics: mockAnalytics }))

const { CompileError } = await import("./typst")
const { reportCompileError, compileErrorCount, firstCompileErrorMessage } = await import("./report-compile")
const { logger } = await import("./client-logger")
const { captureSentryExceptionDeferred } = await import("./report-error")

const loggerError = vi.mocked(logger.error)
const sentryCapture = vi.mocked(captureSentryExceptionDeferred)
const compileFailed = vi.mocked(mockAnalytics.compileFailed)

function makeError(overrides: Partial<ConstructorParameters<typeof CompileError>[1]> = {}) {
  return new CompileError(overrides.details ? "Typst compilation failed" : "Compilation failed", overrides)
}

describe("compileErrorCount", () => {
  it("counts only error-severity diagnostics", () => {
    const err = makeError({
      diagnostics: [
        { severity: "error", message: "a" },
        { severity: "warning", message: "b" },
        { severity: "error", message: "c" },
        { severity: "info", message: "d" },
      ],
    })
    expect(compileErrorCount(err)).toBe(2)
  })

  it("returns 0 when there are no errors", () => {
    const err = makeError({ diagnostics: [{ severity: "warning", message: "b" }] })
    expect(compileErrorCount(err)).toBe(0)
  })
})

describe("firstCompileErrorMessage", () => {
  it("returns the first error diagnostic message", () => {
    const err = makeError({
      diagnostics: [
        { severity: "warning", message: "warn" },
        { severity: "error", message: "first error" },
        { severity: "error", message: "second error" },
      ],
    })
    expect(firstCompileErrorMessage(err)).toBe("first error")
  })

  it("returns undefined when there are no errors", () => {
    const err = makeError({ diagnostics: [{ severity: "warning", message: "warn" }] })
    expect(firstCompileErrorMessage(err)).toBeUndefined()
  })
})

describe("reportCompileError", () => {
  beforeEach(() => {
    loggerError.mockClear()
    sentryCapture.mockClear()
    compileFailed.mockClear()
  })

  it("logs typst failures with structured context and skips Sentry", () => {
    const err = makeError({
      kind: "typst",
      diagnostics: [
        { severity: "error", message: "expected semicolon" },
        { severity: "warning", message: "unused variable" },
        { severity: "error", message: "type mismatch" },
      ],
      elapsedMs: 42,
      details: "expected semicolon (3:5-3:10)\ntype mismatch",
    })

    reportCompileError(err)

    expect(loggerError).toHaveBeenCalledWith("Typst compilation failed", {
      event: "compile_error",
      kind: "typst",
      error_count: 2,
      warning_count: 1,
      diagnostic_count: 3,
      elapsed_ms: 42,
      first_error: "expected semicolon",
      details: "expected semicolon (3:5-3:10)\ntype mismatch",
    })
    expect(compileFailed).toHaveBeenCalledWith("typst", {
      durationMs: 42,
      message: "expected semicolon",
      errorCount: 2,
    })
    expect(sentryCapture).not.toHaveBeenCalled()
  })

  it("reports every kind to PostHog, omitting duration when unknown", () => {
    reportCompileError(makeError({ kind: "validation" }))

    expect(compileFailed).toHaveBeenCalledWith("validation", {
      durationMs: undefined,
      message: "Compilation failed",
      errorCount: 0,
    })
    expect(sentryCapture).not.toHaveBeenCalled()
  })

  it.each(["timeout", "no-output", "internal"] as const)(
    "reports %s failures to Sentry with fingerprint",
    (kind) => {
      const err = makeError({ kind, details: undefined })

      reportCompileError(err)

      expect(compileFailed).toHaveBeenCalledWith(kind, {
        durationMs: undefined,
        message: "Compilation failed",
        errorCount: 0,
      })
      expect(sentryCapture).toHaveBeenCalledWith(
        err,
        { context: "compile" },
        ["compile-error", kind, "Compilation failed"],
      )
    },
  )

  it("reports engine failures to telemetry but skips Sentry", () => {
    const err = makeError({ kind: "engine", details: "Failed to fetch" })

    reportCompileError(err)

    expect(compileFailed).toHaveBeenCalledWith("engine", {
      durationMs: undefined,
      message: "Typst compilation failed",
      errorCount: 0,
    })
    expect(sentryCapture).not.toHaveBeenCalled()
  })

  it("forwards init wait and engine readiness to telemetry when present", () => {
    const err = makeError({ kind: "engine", initWaitMs: 12_345, engineWasReady: false })

    reportCompileError(err)

    expect(compileFailed).toHaveBeenCalledWith("engine", {
      durationMs: undefined,
      message: "Compilation failed",
      errorCount: 0,
      initWaitMs: 12_345,
      engineWasReady: false,
    })
    const context = loggerError.mock.calls[0][1] as Record<string, unknown>
    expect(context.init_wait_ms).toBe(12_345)
    expect(context.engine_was_ready).toBe(false)
  })

  it("uses the first error message for the Sentry fingerprint", () => {
    const err = makeError({
      kind: "internal",
      diagnostics: [{ severity: "error", message: "wasm crashed hard" }],
    })

    reportCompileError(err)

    expect(sentryCapture).toHaveBeenCalledWith(err, { context: "compile" }, ["compile-error", "internal", "wasm crashed hard"])
  })

  it("truncates long first error messages", () => {
    const longMessage = "x".repeat(600)
    const err = makeError({ kind: "typst", diagnostics: [{ severity: "error", message: longMessage }] })

    reportCompileError(err)

    const context = loggerError.mock.calls[0][1] as Record<string, unknown>
    expect(context.first_error).toBe("x".repeat(500))
  })

  it("truncates long details", () => {
    const err = makeError({ kind: "typst", details: "y".repeat(5_000) })

    reportCompileError(err)

    const context = loggerError.mock.calls[0][1] as Record<string, unknown>
    expect(context.details).toBe("y".repeat(4_000))
  })

  it("falls back to the error message when there are no error diagnostics", () => {
    const err = makeError({ kind: "internal" })

    reportCompileError(err)

    expect(loggerError).toHaveBeenCalledWith("Compilation failed", expect.objectContaining({ first_error: "Compilation failed" }))
  })

  it("falls back to internal kind when kind is missing at runtime", () => {
    const err = {
      message: "bare error",
      diagnostics: [],
      elapsedMs: 0,
    } as unknown as InstanceType<typeof CompileError>

    reportCompileError(err)

    expect(loggerError).toHaveBeenCalledWith("bare error", expect.objectContaining({ kind: "internal", first_error: "bare error" }))
    expect(compileFailed).toHaveBeenCalledWith("internal", {
      durationMs: undefined,
      message: "bare error",
      errorCount: 0,
    })
    expect(sentryCapture).toHaveBeenCalledWith(
      expect.objectContaining({ message: "bare error" }),
      { context: "compile" },
      ["compile-error", "internal", "bare error"],
    )
  })
})
