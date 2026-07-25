import { SpanStatusCode } from "@opentelemetry/api"

export interface Span {
  traceId: string
  spanId: string
  parentSpanId?: string
  name: string
  status: "ok" | "error"
  startTime: number
  endTime?: number
  durationMs?: number
  attributes?: Record<string, unknown>
}

function randomHex(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length / 2))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}

export function generateTraceId(): string {
  return randomHex(32)
}

function generateSpanId(): string {
  return randomHex(16)
}

export function createSpan(
  name: string,
  traceId: string,
  parentSpanId?: string
): Span {
  return {
    traceId,
    spanId: generateSpanId(),
    parentSpanId,
    name,
    status: "ok",
    startTime: Date.now(),
  }
}

export function endSpan(
  span: Span,
  status?: "ok" | "error"
): Span {
  span.endTime = Date.now()
  span.durationMs = span.endTime - span.startTime
  if (status) span.status = status
  return span
}

const TRACEPARENT_VERSION = "00"

export function parseTraceparent(header: string | null): { traceId: string; parentSpanId: string } | null {
  if (!header) return null
  const parts = header.split("-")
  if (parts.length < 3) return null
  const [version, traceId, parentSpanId] = parts
  if (version !== "00") return null
  if (traceId.length !== 32 || parentSpanId.length !== 16) return null
  return { traceId, parentSpanId }
}

export function formatTraceparent(traceId: string, spanId: string): string {
  return `${TRACEPARENT_VERSION}-${traceId}-${spanId}-01`
}

export function statusCodeFromSpan(span: Span): SpanStatusCode {
  return span.status === "error" ? SpanStatusCode.ERROR : SpanStatusCode.OK
}
