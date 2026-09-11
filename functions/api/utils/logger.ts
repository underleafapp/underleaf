import { ingestToAxiom, type AxiomEvent } from "./axiom"
import { createSpan, endSpan, type Span } from "./trace"
import { truncate, MAX_ERROR_TEXT } from "./limits"

export type LogLevel = "debug" | "info" | "warn" | "error"

interface LoggerOptions {
  /** Disable console/telemetry emission for direct handler tests or adapters. */
  enabled?: boolean
  dataset?: string
  token?: string
  apiUrl?: string
  waitUntil?: (promise: Promise<unknown>) => void
  request?: {
    method: string
    path: string
    cfRay?: string
    userAgent?: string
    ip?: string
  }
  userId?: string
  environment?: string
}

/** Event fields owned by the logger that caller-provided attrs must not clobber. */
const RESERVED_KEYS = new Set([
  "_time",
  "type",
  "level",
  "message",
  "traceId",
  "spanId",
  "parentSpanId",
  "name",
  "status",
  "durationMs",
  "method",
  "path",
  "userId",
  "environment",
  "cfRay",
  "userAgent",
  "ip",
])

/**
 * Detect an Error, including errors created in a different realm (Workers)
 * where `instanceof Error` can be false.
 */
export function isErrorLike(value: unknown): value is Error {
  if (value instanceof Error) return true
  if (typeof value !== "object" || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.message === "string" &&
    typeof candidate.stack === "string"
  )
}

/** Truncate a stack trace to MAX_ERROR_TEXT; undefined-safe and empty-safe. */
export function truncateStack(stack: unknown): string | undefined {
  if (typeof stack !== "string" || stack.length === 0) return undefined
  const truncated = truncate(stack, MAX_ERROR_TEXT)
  return truncated.length === 0 ? undefined : truncated
}

function formatCauseValue(value: unknown): string {
  if (isErrorLike(value)) {
    const err = value as Error
    return `${err.name || "Error"}: ${err.message || String(err)}`
  }
  if (typeof value === "string") return value
  if (value && typeof value === "object" && typeof (value as Record<string, unknown>).message === "string") {
    return (value as Record<string, unknown>).message as string
  }
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

/** Flatten an Error's `.cause` chain into "outer <- inner", capped in depth. */
export function formatCauseChain(error: Error): string | undefined {
  const MAX_CAUSE_DEPTH = 5
  const parts: string[] = []
  let cause: unknown = error.cause
  let depth = 0
  while (cause !== undefined && cause !== null && depth < MAX_CAUSE_DEPTH) {
    parts.push(formatCauseValue(cause))
    cause = isErrorLike(cause) ? (cause as Error).cause : undefined
    depth++
  }
  if (parts.length === 0) return undefined
  const chain = parts.join(" <- ")
  const truncated = truncate(chain, MAX_ERROR_TEXT)
  return truncated.length === 0 ? undefined : truncated
}

/** Build a console-safe JSON of attrs; Error instances become "Name: message". */
function stringifyAttrs(attrs: Record<string, unknown>): string {
  try {
    return JSON.stringify(attrs, (_key, value) =>
      isErrorLike(value) ? `${(value as Error).name || "Error"}: ${(value as Error).message || String(value)}` : value
    )
  } catch {
    return "[unserializable context]"
  }
}

export class Logger {
  private events: AxiomEvent[] = []
  private flushScheduled = false
  private dataset?: string
  private token?: string
  private apiUrl?: string
  private waitUntil?: (promise: Promise<unknown>) => void
  private request?: { method: string; path: string; cfRay?: string; userAgent?: string; ip?: string }
  private userId?: string
  private environment?: string
  private spanStack: Span[] = []
  private _traceId?: string
  private enabled: boolean

  constructor(options: LoggerOptions = {}) {
    this.enabled = options.enabled !== false
    this.dataset = options.dataset
    this.token = options.token
    this.apiUrl = options.apiUrl
    this.waitUntil = options.waitUntil
    this.request = options.request
    this.userId = options.userId
    this.environment = options.environment
  }

  private scheduleFlush() {
    if (this.flushScheduled) return
    this.flushScheduled = true
    const promise = Promise.resolve().then(() => this.flush())
    if (this.waitUntil) {
      this.waitUntil(promise.then(() => {}))
    }
  }

  private async flush() {
    this.flushScheduled = false
    if (this.events.length === 0) return
    const batch = this.events.splice(0)
    if (this.token && this.dataset) {
      await ingestToAxiom(this.dataset, this.token, batch, this.apiUrl)
    }
  }

  /**
   * Expand Error-like values in attrs into structured <key>, <key>Name,
   * <key>Stack and <key>Cause fields; drop caller attrs that would clobber the
   * event schema; pass everything else through untouched.
   */
  private expandErrors(attrs?: Record<string, unknown>): Record<string, unknown> {
    if (!attrs) return {}
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(attrs)) {
      if (RESERVED_KEYS.has(key)) continue
      if (!isErrorLike(value)) {
        out[key] = value
        continue
      }
      const err = value as Error
      out[key] = err.message || String(err)
      const name = err.name || "Error"
      if (!(`${key}Name` in attrs)) out[`${key}Name`] = name
      if (!(`${key}Stack` in attrs)) {
        const stack = truncateStack(err.stack)
        if (stack !== undefined) out[`${key}Stack`] = stack
      }
      const cause = formatCauseChain(err)
      if (cause !== undefined && !(`${key}Cause` in attrs)) out[`${key}Cause`] = cause
    }
    return out
  }

  private log(
    level: LogLevel,
    message: string,
    attrs?: Record<string, unknown>
  ) {
    if (!this.enabled) return
    const activeSpan = this.spanStack[this.spanStack.length - 1]
    const event: AxiomEvent = {
      _time: new Date().toISOString(),
      type: "log",
      level,
      message,
      traceId: this._traceId || activeSpan?.traceId,
      method: this.request?.method,
      path: this.request?.path,
      userId: this.userId,
      spanId: activeSpan?.spanId,
      environment: this.environment,
      cfRay: this.request?.cfRay,
      userAgent: this.request?.userAgent,
      ip: this.request?.ip,
      ...this.expandErrors(attrs),
    }
    this.events.push(event)

    const prefix = `[${level.toUpperCase()}]`
    const suffix = attrs && Object.keys(attrs).length > 0
      ? ` ${stringifyAttrs(attrs)}`
      : ""
    const trace = this._traceId
      ? ` [${this._traceId.slice(0, 8)}]`
      : ""
    switch (level) {
      case "error":
        console.error(`${prefix}${trace} ${message}${suffix}`)
        break
      case "warn":
        console.warn(`${prefix}${trace} ${message}${suffix}`)
        break
      default:
        console.log(`${prefix}${trace} ${message}${suffix}`)
    }

    this.scheduleFlush()
  }

  traceId(value: string) {
    this._traceId = value
    return this
  }

  setUserId(userId: string) {
    this.userId = userId
  }

  debug(message: string, attrs?: Record<string, unknown>) {
    this.log("debug", message, attrs)
  }

  info(message: string, attrs?: Record<string, unknown>) {
    this.log("info", message, attrs)
  }

  warn(message: string, attrs?: Record<string, unknown>) {
    this.log("warn", message, attrs)
  }

  error(message: string, attrs?: Record<string, unknown>) {
    this.log("error", message, attrs)
  }

  startSpan(
    name: string,
    attrs?: Record<string, unknown>
  ): Span {
    const parent = this.spanStack[this.spanStack.length - 1]
    const traceId = parent?.traceId || this._traceId || crypto.randomUUID()
    const span = createSpan(name, traceId, parent?.spanId)
    if (attrs) span.attributes = attrs
    this.spanStack.push(span)
    this.info(`span:start ${name}`)
    return span
  }

  endSpan(status?: "ok" | "error", extraAttrs?: Record<string, unknown>) {
    const span = this.spanStack.pop()
    if (!span) return
    endSpan(span, status)
    const spanAttributes = this.expandErrors(span.attributes as Record<string, unknown>)
    const spanExtra = this.expandErrors(extraAttrs)
    const event: AxiomEvent = {
      _time: new Date(span.endTime!).toISOString(),
      type: "span",
      traceId: span.traceId,
      spanId: span.spanId,
      parentSpanId: span.parentSpanId,
      name: span.name,
      status: span.status,
      durationMs: span.durationMs,
      ...spanAttributes,
      ...spanExtra,
    }
    this.events.push(event)
    let suffix = ""
    if (status === "error") {
      const errorField = spanExtra.error ?? extraAttrs?.error
      if (errorField !== undefined) {
        suffix = ` error=${isErrorLike(errorField) ? `${errorField.name || "Error"}: ${errorField.message || String(errorField)}` : errorField}`
      } else if (extraAttrs?.["http.status_code"]) {
        suffix = ` status=${extraAttrs["http.status_code"]}`
      }
    }
    this.info(
      `span:end ${span.name} ${span.durationMs}ms ${status || "ok"}${suffix}`
    )
    this.scheduleFlush()
  }

  async forceFlush() {
    this.flushScheduled = false
    await this.flush()
  }

  currentSpan(): Span | undefined {
    return this.spanStack[this.spanStack.length - 1]
  }
}
