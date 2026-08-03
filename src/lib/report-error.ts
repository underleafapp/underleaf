import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"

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

function toError(body: { message: string; stack?: string }): Error {
  const err = new Error(body.message)
  if (body.stack) err.stack = body.stack
  return err
}

function sendError(body: Omit<ErrorReport, "url" | "userAgent" | "timestamp">) {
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

  captureSentryException(toError(body), { componentStack: body.componentStack })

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
