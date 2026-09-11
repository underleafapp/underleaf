import { describe, it, expect, vi } from "vitest"
import {
  CompileErrorCls,
  compileToPdf,
  mockCompiler,
  SUCCESS_RESULT,
  timeoutSpy,
  installTypstTestLifecycle,
} from "./typst-test-harness"

installTypstTestLifecycle()

describe("CompileError", () => {
  it("has correct name and message", () => {
    const err = new CompileErrorCls("test error", { details: "details" })
    expect(err.name).toBe("CompileError")
    expect(err.message).toBe("test error")
    expect(err.details).toBe("details")
  })

  it("works without details", () => {
    const err = new CompileErrorCls("simple error")
    expect(err.details).toBeUndefined()
  })

  it("defaults kind to internal", () => {
    const err = new CompileErrorCls("simple error")
    expect(err.kind).toBe("internal")
  })

  it("accepts an explicit kind", () => {
    const err = new CompileErrorCls("simple error", { kind: "timeout" })
    expect(err.kind).toBe("timeout")
  })
})

describe("compileToPdf", () => {
  it("returns CompileResult on successful compilation", async () => {
    const result = await compileToPdf("#test")

    expect(result.pdf).toEqual(new Uint8Array([1, 2, 3]))
    expect(result.diagnostics).toEqual([])
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0)
  })

  it("passes warnings diagnostics through without throwing", async () => {
    mockCompiler.compile.mockResolvedValueOnce({
      diagnostics: [
        { severity: "warning", message: "Unused variable", range: "5:1-5:10" },
        { severity: "info", message: "Compilation finished" },
      ],
      result: new Uint8Array([4, 5, 6]),
    })

    const result = await compileToPdf("#test")

    expect(result.pdf).toEqual(new Uint8Array([4, 5, 6]))
    expect(result.diagnostics).toHaveLength(2)
  })

  it("calls compiler.addSource with the typst source", async () => {
    await compileToPdf("= Hello\nWorld")

    expect(mockCompiler.addSource).toHaveBeenCalledWith(
      expect.stringContaining(".typ"),
      "= Hello\nWorld",
    )
  })

  it("calls compiler.compile with correct options", async () => {
    await compileToPdf("#test")

    expect(mockCompiler.compile).toHaveBeenCalledWith({
      mainFilePath: expect.stringContaining(".typ"),
      format: "pdf",
      diagnostics: "full",
    })
  })

  it("resets compiler before compilation", async () => {
    await compileToPdf("#test")

    expect(mockCompiler.reset).toHaveBeenCalled()
  })

  it("resets before addSource", async () => {
    await compileToPdf("#test")

    expect(mockCompiler.reset).toHaveBeenCalledBefore(mockCompiler.addSource)
  })

  describe("error diagnostics", () => {
    it("throws CompileError when Typst returns error diagnostics", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [
          { severity: "error", message: "expected semicolon", range: "3:5-3:10" },
        ],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toBe("Typst compilation failed")
      expect(err.details).toContain("expected semicolon")
      expect(err.details).toContain("(3:5-3:10)")
      expect(err.kind).toBe("typst")
    })

    it("attaches diagnostics and elapsedMs to the error", async () => {
      const errorDiag = { severity: "error" as const, message: "syntax error" }
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [errorDiag],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err.diagnostics).toEqual([errorDiag])
      expect(err.elapsedMs).toBeGreaterThanOrEqual(0)
    })

    it("formats error with package prefix", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [
          { severity: "error", message: "undefined variable", package: "mypkg" },
        ],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err.details).toContain("[mypkg] undefined variable")
    })

    it("omits package prefix for none-type package", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [
          { severity: "error", message: "type error", package: "none" },
        ],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err.details).toBe("type error")
    })

    it("joins multiple error diagnostics with newlines", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [
          { severity: "error", message: "first error" },
          { severity: "error", message: "second error" },
          { severity: "warning", message: "just a warning" },
          { severity: "error", message: "third error" },
        ],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err.details).toBe("first error\nsecond error\nthird error")
    })

    it("does not include range when range is absent", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [
          { severity: "error", message: "no location info" },
        ],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err.details).toBe("no location info")
      expect(err.details).not.toContain("(")
    })
  })

  describe("timeout", () => {
    it("rejects with CompileError after 30 seconds", async () => {
      // Warm the engine first so the only timer in play is the compile
      // timeout (a cold engine registers its own load budget timer).
      await compileToPdf("#warmup")

      let fireTimeout: () => void
      timeoutSpy.current = vi.spyOn(globalThis, "setTimeout").mockImplementation(((cb: () => void, _ms: number) => {
        fireTimeout = cb
        return 0 as unknown as ReturnType<typeof setTimeout>
      }) as typeof setTimeout)

      mockCompiler.compile.mockReturnValue(new Promise(() => {}))

      const promise = compileToPdf("#test")

      await vi.waitFor(() => {
        expect(fireTimeout).toBeDefined()
      })

      fireTimeout!()

      const err = await promise.catch((e) => e)
      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toMatch(/timed out/i)
      expect(err.kind).toBe("timeout")
    })
  })

  describe("abort", () => {
    it("rejects immediately when signal is already aborted", async () => {
      const controller = new AbortController()
      controller.abort()

      const promise = compileToPdf("#test", undefined, controller.signal)

      const err = await promise.catch((e) => e)
      expect(err).toBeInstanceOf(DOMException)
      expect(err.name).toBe("AbortError")
    })

    it("rejects with AbortError when aborted during compilation", async () => {
      const controller = new AbortController()
      mockCompiler.compile.mockReturnValue(new Promise(() => {}))

      const promise = compileToPdf("#test", undefined, controller.signal)

      await vi.waitFor(() => {
        expect(mockCompiler.compile).toHaveBeenCalled()
      })

      controller.abort()

      const err = await promise.catch((e) => e)
      expect(err).toBeInstanceOf(DOMException)
      expect(err.name).toBe("AbortError")
    })
  })

  describe("empty output", () => {
    it("throws CompileError when result is null", async () => {
      mockCompiler.compile.mockResolvedValueOnce({})

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toBe("Compilation produced no output")
      expect(err.kind).toBe("no-output")
    })

    it("throws CompileError when result.result is empty Uint8Array", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        result: new Uint8Array(0),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toBe("Compilation produced no output")
      expect(err.kind).toBe("no-output")
    })
  })

  describe("unexpected errors", () => {
    it("wraps JS Error in CompileError", async () => {
      mockCompiler.compile.mockRejectedValue(new Error("internal compiler error"))

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toBe("internal compiler error")
      expect(err.details).toBeDefined()
      expect(err.kind).toBe("internal")
    })

    it("wraps non-Error thrown value in CompileError", async () => {
      mockCompiler.compile.mockRejectedValue("string error message")

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toBe("string error message")
    })

    it("propagates existing CompileError with diagnostics and elapsedMs", async () => {
      const raw = new CompileErrorCls("bare")
      mockCompiler.compile.mockRejectedValue(raw)

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBe(raw)
      expect(err.diagnostics).toEqual([])
      expect(err.elapsedMs).toBeGreaterThanOrEqual(0)
    })
  })
})
