import { CompileError, type CompileErrorKind } from "./typst"
import { logger } from "./client-logger"
import { captureSentryException } from "./sentry"

const MAX_FIRST_ERROR = 500
const MAX_DETAILS = 4_000
const MAX_FINGERPRINT_SEGMENT = 80

/**
 * Failure kinds that indicate a bug on our side (compiler crash, timeout,
 * unexpected exception) rather than expected document/template content errors.
 * Only these are reported to Sentry; all kinds go to Axiom + PostHog.
 */
const SENTRY_KINDS: ReadonlySet<string> = new Set(["timeout", "no-output", "internal"])

export function compileErrorCount(err: CompileError): number {
  return err.diagnostics.filter((d) => d.severity === "error").length
}

export function firstCompileErrorMessage(err: CompileError): string | undefined {
  return err.diagnostics.find((d) => d.severity === "error")?.message
}

function truncate(value: string | undefined, max: number): string | undefined {
  if (!value) return undefined
  return value.length > max ? value.slice(0, max) : value
}

/**
 * Central reporter for document compilation failures. Called exactly once per
 * failed compile from the mutation funnel (`use-compile`) and the agent's
 * direct `submitCompile` path. Never logs aborts — callers screen those out.
 */
export function reportCompileError(err: CompileError): void {
  const kind: CompileErrorKind = err.kind ?? "internal"
  const errors = err.diagnostics.filter((d) => d.severity === "error")
  const warnings = err.diagnostics.filter((d) => d.severity === "warning")
  const firstError = truncate(firstCompileErrorMessage(err) ?? err.message, MAX_FIRST_ERROR)

  logger.error(err.message, {
    event: "compile_error",
    kind,
    error_count: errors.length,
    warning_count: warnings.length,
    diagnostic_count: err.diagnostics.length,
    elapsed_ms: err.elapsedMs,
    first_error: firstError,
    details: truncate(err.details, MAX_DETAILS),
  })

  if (SENTRY_KINDS.has(kind)) {
    captureSentryException(
      err,
      { context: "compile" },
      ["compile-error", kind, (firstError ?? err.message).slice(0, MAX_FINGERPRINT_SEGMENT)],
    )
  }
}