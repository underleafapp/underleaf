import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"

export interface ErrorReport {
  message: string
  stack?: string
  componentStack?: string
  url: string
  userAgent: string
  timestamp: number
  traceId?: string
}

export function generateClientTraceId(): string {
  return crypto.randomUUID()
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
    stack: body.stack,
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
    stack: error.stack,
    componentStack,
  })
}

export function installGlobalErrorHandlers() {
  if (typeof window === "undefined") return

  window.addEventListener("error", (event) => {
    sendError({
      message: event.message || "Script error",
      stack: event.error?.stack,
    })
  })

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason
    const message = reason?.message || reason?.toString() || "Unhandled rejection"
    const stack = reason?.stack
    sendError({ message, stack })
  })
}
