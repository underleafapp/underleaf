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

export function generateTraceId(): string {
  return crypto.randomUUID()
}

function generateSpanId(): string {
  return crypto.randomUUID().slice(0, 8)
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
