export type LogLevel = "debug" | "info" | "warn" | "error"

interface LogEvent {
  timestamp: number
  level: LogLevel
  message: string
  url: string
  userAgent: string
  context?: Record<string, unknown>
}

const FLUSH_INTERVAL_MS = 10_000
const FLUSH_THRESHOLD = 20
const ENV = import.meta.env.VITE_APP_ENV || "development"

/** A document window can send page telemetry; workers deliberately cannot. */
function isPageContext(): boolean {
  return typeof window !== "undefined" && typeof window.addEventListener === "function"
}

function runtimeMetadata(): Pick<LogEvent, "url" | "userAgent"> {
  const runtimeLocation = typeof location === "undefined" ? undefined : location
  const runtimeNavigator = typeof navigator === "undefined" ? undefined : navigator
  return {
    url: runtimeLocation?.href ?? "",
    userAgent: runtimeNavigator?.userAgent ?? "",
  }
}

class ClientLogger {
  private buffer: LogEvent[] = []
  private timer: ReturnType<typeof setInterval> | null = null
  private traceId: string | null = null
  private lastLogTimes = new Map<string, number>()

  constructor() {
    if (typeof window === "undefined") return
    window.addEventListener("pagehide", () => this.flushSync())
  }

  setTraceId(id: string) {
    this.traceId = id
  }

  private enqueue(level: LogLevel, message: string, context?: Record<string, unknown>) {
    const event: LogEvent = {
      timestamp: Date.now(),
      level,
      message,
      ...runtimeMetadata(),
      context,
    }

    if (import.meta.env.DEV) {
      const prefix = `[${level.toUpperCase()}]`
      const suffix = context && Object.keys(context).length > 0 ? ` ${JSON.stringify(context)}` : ""
      switch (level) {
        case "error":
          console.error(`${prefix} ${message}${suffix}`)
          break
        case "warn":
          console.warn(`${prefix} ${message}${suffix}`)
          break
        default:
          console.log(`${prefix} ${message}${suffix}`)
      }
    }

    // The Typst compiler runs in a dedicated Worker. Keep its development
    // console output, but do not retain a worker forever with a page-only
    // telemetry interval or attempt to send logs through the document API.
    if (!isPageContext()) return

    // Throttle rapid repeated identical logs to avoid cascading 429 floods
    const logKey = `${level}:${message}`
    const now = Date.now()
    const lastTime = this.lastLogTimes.get(logKey) ?? 0
    if (now - lastTime < 1000) {
      return
    }
    this.lastLogTimes.set(logKey, now)

    this.buffer.push(event)
    if (this.buffer.length >= FLUSH_THRESHOLD) {
      this.flush()
    }
    this.ensureTimer()
  }

  private ensureTimer() {
    if (this.timer) return
    this.timer = setInterval(() => this.flush(), FLUSH_INTERVAL_MS)
  }

  private async flush() {
    if (!isPageContext() || this.buffer.length === 0) return
    const batch = this.buffer.splice(0)
    const body = JSON.stringify({ events: batch, traceId: this.traceId, environment: ENV })

    try {
      if (typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon("/api/log", body)
      } else {
        fetch("/api/log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
        }).catch(() => {
          if (import.meta.env.DEV) console.warn("[logger] fetch flush failed")
        })
      }
    } catch {
      if (import.meta.env.DEV) console.warn("[logger] sendBeacon flush failed")
    }
  }

  private flushSync() {
    if (!isPageContext() || this.buffer.length === 0 || typeof navigator.sendBeacon !== "function") return
    const batch = this.buffer.splice(0)
    const body = JSON.stringify({ events: batch, traceId: this.traceId, environment: ENV })
    try {
      navigator.sendBeacon("/api/log", body)
    } catch {
      if (import.meta.env.DEV) console.warn("[logger] sync flush failed")
    }
  }

  debug(message: string, context?: Record<string, unknown>) {
    this.enqueue("debug", message, context)
  }

  info(message: string, context?: Record<string, unknown>) {
    this.enqueue("info", message, context)
  }

  warn(message: string, context?: Record<string, unknown>) {
    this.enqueue("warn", message, context)
  }

  error(message: string, context?: Record<string, unknown>) {
    this.enqueue("error", message, context)
  }
}

export const logger = new ClientLogger()
