import { CompileError, type CompileErrorKind } from "./compile-errors"
import { logger } from "./client-logger"
import { captureSentryExceptionDeferred } from "./report-error"
import { Analytics } from "./analytics"

const MAX_FIRST_ERROR = 500
const MAX_DETAILS = 4_000
const MAX_FINGERPRINT_SEGMENT = 80

/**
 * Failure kinds that indicate a bug on our side (compiler crash, timeout,
 * unexpected exception) rather than expected document/template content errors
 * or engine/network availability problems. Only these are reported to Sentry;
 * all kinds go to Axiom + PostHog.
 */
const SENTRY_KINDS: ReadonlySet<CompileErrorKind> = new Set(["timeout", "no-output", "internal"])

export function compileErrorCount(err: CompileError): number {
  return (err.diagnostics ?? []).filter((d) => d.severity === "error").length
}

export function firstCompileErrorMessage(err: CompileError): string | undefined {
  return (err.diagnostics ?? []).find((d) => d.severity === "error")?.message
}

function truncate(value: string | undefined, max: number): string | undefined {
  if (!value) return undefined
  return value.length > max ? value.slice(0, max) : value
}

/**
 * Central reporter for document compilation failures — the single funnel for
 * every failed compile: the editor mutation funnel (`use-compile`), the
 * agent's direct `submitCompile` path, and the preview route. All kinds are
 * logged to Axiom and PostHog (`compile_failed`); only bug-like kinds are
 * also reported to Sentry. Never logs aborts — callers screen those out.
 */
export function reportCompileError(err: CompileError): void {
  // The funnel runs inside catch blocks, so it must never throw — tolerate
  // structurally partial errors (e.g. mocks, future refactors) gracefully.
  const kind: CompileErrorKind = err.kind ?? "internal"
  const diagnostics = err.diagnostics ?? []
  const errors = diagnostics.filter((d) => d.severity === "error")
  const warnings = diagnostics.filter((d) => d.severity === "warning")
  const firstError = truncate(firstCompileErrorMessage(err) ?? err.message, MAX_FIRST_ERROR)

  const context: Record<string, unknown> = {
    event: "compile_error",
    kind,
    error_count: errors.length,
    warning_count: warnings.length,
    diagnostic_count: diagnostics.length,
    elapsed_ms: err.elapsedMs,
    first_error: firstError,
    details: truncate(err.details, MAX_DETAILS),
  }
  if (err.initWaitMs !== undefined) context.init_wait_ms = err.initWaitMs
  if (err.engineWasReady !== undefined) context.engine_was_ready = err.engineWasReady
  logger.error(err.message, context)

  Analytics.compileFailed(kind, {
    durationMs: err.elapsedMs > 0 ? err.elapsedMs : undefined,
    message: firstError,
    errorCount: errors.length,
    ...(err.initWaitMs !== undefined ? { initWaitMs: err.initWaitMs } : {}),
    ...(err.engineWasReady !== undefined ? { engineWasReady: err.engineWasReady } : {}),
  })

  if (SENTRY_KINDS.has(kind)) {
    captureSentryExceptionDeferred(
      err,
      { context: "compile" },
      ["compile-error", kind, (firstError ?? err.message).slice(0, MAX_FINGERPRINT_SEGMENT)],
    )
  }
}
