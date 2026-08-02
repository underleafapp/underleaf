import { ingestToAxiom, type AxiomEvent } from "./axiom"
import { createSpan, endSpan, type Span } from "./trace"

export type LogLevel = "debug" | "info" | "warn" | "error"

interface LoggerOptions {
  dataset?: string
  token?: string
  apiUrl?: string
  waitUntil?: (promise: Promise<unknown>) => void
  request?: { method: string; path: string }
  userId?: string
  environment?: string
}

export class Logger {
  private events: AxiomEvent[] = []
  private flushScheduled = false
  private dataset?: string
  private token?: string
  private apiUrl?: string
  private waitUntil?: (promise: Promise<unknown>) => void
  private request?: { method: string; path: string }
  private userId?: string
  private environment?: string
  private spanStack: Span[] = []
  private _traceId?: string

  constructor(opts: LoggerOptions = {}) {
    this.dataset = opts.dataset
    this.token = opts.token
    this.apiUrl = opts.apiUrl
    this.waitUntil = opts.waitUntil
    this.request = opts.request
    this.userId = opts.userId
    this.environment = opts.environment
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

  private log(
    level: LogLevel,
    message: string,
    attrs?: Record<string, unknown>
  ) {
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
      ...attrs,
    }
    this.events.push(event)

    const prefix = `[${level.toUpperCase()}]`
    const suffix = attrs && Object.keys(attrs).length > 0
      ? ` ${JSON.stringify(attrs)}`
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
    const event: AxiomEvent = {
      _time: new Date(span.endTime!).toISOString(),
      type: "span",
      traceId: span.traceId,
      spanId: span.spanId,
      parentSpanId: span.parentSpanId,
      name: span.name,
      status: span.status,
      durationMs: span.durationMs,
      ...(span.attributes as Record<string, unknown>),
      ...(extraAttrs || {}),
    }
    this.events.push(event)
    let suffix = ""
    if (status === "error") {
      if (extraAttrs?.error) {
        suffix = ` error=${extraAttrs.error}`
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
