import { logger } from "@/lib/client-logger"

export interface ErrorReport {
  message: string
  name?: string
  stack?: string
  cause?: string
  componentStack?: string
  url: string
  userAgent: string
  timestamp: number
  traceId?: string
}

export function generateClientTraceId(): string {
  return crypto.randomUUID()
}

/** Serialize an Error.cause into a compact, JSON-safe string. */
export function formatCause(cause: unknown): string | undefined {
  if (cause === undefined || cause === null) return undefined
  if (cause instanceof Error) return `${cause.name}: ${cause.message}`
  if (typeof cause === "string") return cause
  try {
    return JSON.stringify(cause) ?? undefined
  } catch {
    return String(cause)
  }
}

const BENIGN_MESSAGES = [
  "ResizeObserver loop completed with undelivered notifications",
  "ResizeObserver loop completed with undelivered notifications.",
  "ResizeObserver loop limit exceeded",
  "ResizeObserver loop limit exceeded.",
] as const

/**
 * True when the first real stack frame belongs to a browser extension. The
 * extension schemes appear verbatim in both major stack formats:
 * v8 `at fn (chrome-extension://…)`, Firefox `fn@moz-extension://…`. Only
 * the FIRST frame counts: an app error whose stack merely contains an
 * extension frame somewhere (e.g. an interceptor) is still our error.
 */
function isExtensionStack(stack?: string): boolean {
  if (!stack) return false
  for (const raw of stack.split("\n")) {
    const line = raw.trim()
    if (!line) continue
    if (/^[A-Za-z]*Error:/.test(line)) continue
    return (
      (line.startsWith("at ") || line.includes("@")) &&
      (line.includes("chrome-extension://") || line.includes("moz-extension://"))
    )
  }
  return false
}

/**
 * Errors the browser itself or third-party extensions dispatch on `window` —
 * never actionable, always noise. Filter before it reaches logs/Sentry.
 * Matching is exact on the trimmed message: an app error that merely
 * embeds one of these strings is still reported.
 */
export function isBenignBrowserError(message: string, stack?: string): boolean {
  if (BENIGN_MESSAGES.some((m) => message.trim() === m)) return true
  return isExtensionStack(stack)
}

function toError(body: { message: string; stack?: string }): Error {
  const err = new Error(body.message)
  if (body.stack) err.stack = body.stack
  return err
}

/**
 * Keep Sentry's SDK out of the application shell and route entry chunks. The
 * error-reporting call remains fire-and-forget because telemetry must never
 * delay or fail the user-visible operation that discovered the error.
 */
export function captureSentryExceptionDeferred(
  error: Error,
  context?: Record<string, unknown>,
  fingerprint?: string[],
): void {
  void import("@/lib/sentry")
    .then(({ captureSentryException }) => captureSentryException(error, context, fingerprint))
    .catch(() => undefined)
}

function sendError(body: Omit<ErrorReport, "url" | "userAgent" | "timestamp">) {
  if (isBenignBrowserError(body.message, body.stack)) return
  const payload: ErrorReport = {
    ...body,
    url: window.location.href,
    userAgent: navigator.userAgent,
    timestamp: Date.now(),
  }

  logger.error(body.message, {
    name: body.name,
    stack: body.stack,
    cause: body.cause,
    componentStack: body.componentStack,
  })

  captureSentryExceptionDeferred(toError(body), { componentStack: body.componentStack })

  if (navigator.sendBeacon) {
    navigator.sendBeacon("/api/log-error", JSON.stringify(payload))
  } else {
    fetch("/api/log-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {
      if (import.meta.env.DEV) console.warn("[reportError] fetch failed")
    })
  }
}

export function reportError(error: Error, componentStack?: string) {
  sendError({
    message: error.message || String(error),
    name: error.name,
    componentStack,
    stack: error.stack,
    cause: formatCause(error.cause),
  })
}

export function installGlobalErrorHandlers() {
  if (typeof window === "undefined") return

  window.addEventListener("error", (event) => {
    sendError({
      message: event.message || "Script error",
      name: event.error?.name,
      stack: event.error?.stack,
      cause: event.error ? formatCause(event.error.cause) : undefined,
    })
  })

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason
    const message = reason?.message || reason?.toString() || "Unhandled rejection"
    const stack = reason?.stack
    sendError({
      message,
      name: reason?.name,
      stack,
      cause: reason?.cause !== undefined ? formatCause(reason.cause) : undefined,
    })
  })
}
