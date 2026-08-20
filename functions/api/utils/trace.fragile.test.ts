// @vitest-environment node
import { describe, expect, it } from "vitest"
import { formatTraceparent, parseTraceparent } from "./trace"

const TRACE_ID = "0123456789abcdef0123456789abcdef"
const SPAN_ID = "0123456789abcdef"

describe("parseTraceparent fragile inputs", () => {
  it("accepts a well-formed version 00 traceparent", () => {
    expect(parseTraceparent(`00-${TRACE_ID}-${SPAN_ID}-01`)).toEqual({
      traceId: TRACE_ID,
      parentSpanId: SPAN_ID,
    })
  })

  it("rejects truncated headers that omit trace flags", () => {
    expect(parseTraceparent(`00-${TRACE_ID}-${SPAN_ID}`)).toBeNull()
  })

  it("rejects extra fields for version 00", () => {
    expect(parseTraceparent(`00-${TRACE_ID}-${SPAN_ID}-01-extra`)).toBeNull()
  })

  it("rejects non-hex trace and parent ids", () => {
    expect(parseTraceparent(`00-${"z".repeat(32)}-${SPAN_ID}-01`)).toBeNull()
    expect(parseTraceparent(`00-${TRACE_ID}-${"g".repeat(16)}-01`)).toBeNull()
  })

  it("rejects all-zero trace and parent ids", () => {
    expect(parseTraceparent(`00-${"0".repeat(32)}-${SPAN_ID}-01`)).toBeNull()
    expect(parseTraceparent(`00-${TRACE_ID}-${"0".repeat(16)}-01`)).toBeNull()
  })

  it("rejects malformed trace flags", () => {
    expect(parseTraceparent(`00-${TRACE_ID}-${SPAN_ID}-0`)).toBeNull()
    expect(parseTraceparent(`00-${TRACE_ID}-${SPAN_ID}-zz`)).toBeNull()
  })

  it("round-trips headers emitted by formatTraceparent", () => {
    expect(parseTraceparent(formatTraceparent(TRACE_ID, SPAN_ID))).toEqual({
      traceId: TRACE_ID,
      parentSpanId: SPAN_ID,
    })
  })
})
