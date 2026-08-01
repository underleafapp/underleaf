// @vitest-environment node
import { describe, it, expect } from "vitest"
import {
  createSpan,
  endSpan,
  generateTraceId,
  parseTraceparent,
  formatTraceparent,
  statusCodeFromSpan,
} from "./trace"
import { SpanStatusCode } from "@opentelemetry/api"

describe("trace", () => {
  it("generateTraceId returns a 32 hex char id", () => {
    const id = generateTraceId()
    expect(id).toMatch(/^[0-9a-f]{32}$/)
  })

  it("createSpan builds a span with unique spanId and start time", () => {
    const span = createSpan("op", "trace123")
    expect(span.name).toBe("op")
    expect(span.traceId).toBe("trace123")
    expect(span.spanId).toHaveLength(16)
    expect(span.status).toBe("ok")
    expect(span.parentSpanId).toBeUndefined()
    expect(span.startTime).toBeGreaterThan(0)
  })

  it("createSpan links to parentSpanId", () => {
    const span = createSpan("child", "trace123", "parentSpan")
    expect(span.parentSpanId).toBe("parentSpan")
  })

  it("endSpan sets endTime, durationMs and status", () => {
    const span = createSpan("op", "trace123")
    const ended = endSpan(span, "error")
    expect(ended.status).toBe("error")
    expect(ended.endTime).toBeGreaterThanOrEqual(ended.startTime)
    expect(ended.durationMs).toBeGreaterThanOrEqual(0)
  })

  it("endSpan keeps ok status when none passed", () => {
    const span = createSpan("op", "trace123")
    expect(endSpan(span).status).toBe("ok")
  })

  it("parseTraceparent returns null for missing header", () => {
    expect(parseTraceparent(null)).toBeNull()
  })

  it("parseTraceparent returns null for malformed header", () => {
    expect(parseTraceparent("00-abc")).toBeNull()
  })

  it("parseTraceparent returns null for unsupported version", () => {
    expect(parseTraceparent("01-12345678901234567890123456789012-1234567890123456-01")).toBeNull()
  })

  it("parseTraceparent returns null for wrong lengths", () => {
    expect(parseTraceparent("00-tooshort-tooshort-tooshort-toosho-1234-01")).toBeNull()
  })

  it("parseTraceparent parses a valid header", () => {
    const traceId = "12345678901234567890123456789012"
    const parentId = "abcdefabcdefabcd"
    expect(parseTraceparent(`00-${traceId}-${parentId}-01`)).toEqual({ traceId, parentSpanId: parentId })
  })

  it("formatTraceparent produces a well-formed header", () => {
    const traceId = "12345678901234567890123456789012"
    const spanId = "abcdefabcdefabcd"
    expect(formatTraceparent(traceId, spanId)).toBe(`00-${traceId}-${spanId}-01`)
  })

  it("statusCodeFromSpan maps error to ERROR and ok to OK", () => {
    expect(statusCodeFromSpan({ status: "error" } as any)).toBe(SpanStatusCode.ERROR)
    expect(statusCodeFromSpan({ status: "ok" } as any)).toBe(SpanStatusCode.OK)
  })
})
