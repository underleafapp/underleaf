// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { Logger } from "./logger"

vi.mock("./axiom", () => ({
  ingestToAxiom: vi.fn(),
}))

import * as axiom from "./axiom"

type Captured = Promise<void> | undefined

function makeLogger(opts: Partial<{ token: string; dataset: string }> = {}) {
  let captured: Captured
  const wait = (p: Promise<unknown>) => {
    captured = p as Promise<void>
  }
  const logger = new Logger({
    token: opts.token ?? "token",
    dataset: opts.dataset ?? "dataset",
    waitUntil: wait,
    request: { method: "POST", path: "/api/x" },
  })
  return { logger, wait: () => captured, ingest: vi.mocked(axiom.ingestToAxiom) }
}

describe("Logger", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("batches multiple log calls into a single flush", async () => {
    const { logger, wait, ingest } = makeLogger()
    logger.info("one", { a: 1 })
    logger.warn("two", { b: 2 })
    const flushed = wait()
    await flushed
    expect(ingest).toHaveBeenCalledTimes(1)
    const events = ingest.mock.calls[0][2] as Array<Record<string, unknown>>
    expect(events).toHaveLength(2)
    expect(events[0].message).toBe("one")
    expect(events[0].method).toBe("POST")
    expect(events[1].message).toBe("two")
  })

  it("does not ingest when token or dataset is missing", async () => {
    const { logger, wait, ingest } = makeLogger({ token: "", dataset: "" })
    logger.info("no-upload")
    const flushed = wait()
    await flushed
    expect(ingest).not.toHaveBeenCalled()
  })

  it("forceFlush awaits pending events immediately", async () => {
    const { logger, ingest } = makeLogger()
    logger.error("urgent", { code: 1 })
    await logger.forceFlush()
    expect(ingest).toHaveBeenCalledTimes(1)
  })

  it("creates span events through startSpan/endSpan", async () => {
    const { logger, wait, ingest } = makeLogger()
    const span = logger.startSpan("fetch", { kind: "http" })
    logger.endSpan("ok")
    expect(span.spanId).toHaveLength(16)
    const flushed = wait()
    await flushed
    const events = ingest.mock.calls[0][2] as Array<Record<string, unknown>>
    const spanEvent = events.find((e) => e.type === "span")
    expect(spanEvent).toBeDefined()
    expect(spanEvent?.name).toBe("fetch")
    expect(spanEvent?.status).toBe("ok")
  })

  it("endSpan without an active span is a no-op", async () => {
    const { logger, wait, ingest } = makeLogger()
    logger.endSpan("error")
    const flushed = wait()
    await flushed
    expect(ingest).not.toHaveBeenCalled()
  })

  it("nested spans track parent span ids", () => {
    const { logger, wait, ingest } = makeLogger()
    outer()
    function outer() {
      const parent = logger.startSpan("outer")
      parent!
      const child = logger.startSpan("inner")
      expect(child.parentSpanId).toBeDefined()
      logger.endSpan()
      logger.endSpan()
    }
    void wait
    void ingest
  })

  it("carries traceId onto emitted events", async () => {
    const { logger, wait, ingest } = makeLogger()
    logger.traceId("0123456789abcdef0123456789abcdef")
    logger.info("traced")
    const flushed = wait()
    await flushed
    const events = ingest.mock.calls[0][2] as Array<Record<string, unknown>>
    expect(events[0].traceId).toBe("0123456789abcdef0123456789abcdef")
  })
})

describe("Logger error expansion", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  function firstOf(ingest: ReturnType<typeof makeLogger>["ingest"]): Record<string, unknown> {
    return (ingest.mock.calls[0][2] as Array<Record<string, unknown>>)[0]
  }

  it("expands an Error under the error key", async () => {
    const { logger, wait, ingest } = makeLogger()
    logger.error("boom", { error: new Error("boom") })
    await wait()
    const event = firstOf(ingest)
    expect(event.error).toBe("boom")
    expect(event.errorName).toBe("Error")
    expect(typeof event.errorStack).toBe("string")
    expect(event.errorCause).toBeUndefined()
  })

  it("expands an Error under any attr key", async () => {
    const { logger, wait, ingest } = makeLogger()
    logger.error("bad", { failure: new TypeError("invalid") })
    await wait()
    const event = firstOf(ingest)
    expect(event.failure).toBe("invalid")
    expect(event.failureName).toBe("TypeError")
    expect(typeof event.failureStack).toBe("string")
  })

  it("passes strings through without expansion", async () => {
    const { logger, wait, ingest } = makeLogger()
    logger.error("boom", { error: "plain string" })
    await wait()
    const event = firstOf(ingest)
    expect(event.error).toBe("plain string")
    expect(event.errorName).toBeUndefined()
    expect(event.errorStack).toBeUndefined()
  })

  it("passes non-error objects through unchanged", async () => {
    const { logger, wait, ingest } = makeLogger()
    logger.error("boom", { error: { code: 500, detail: "x" } })
    await wait()
    const event = firstOf(ingest)
    expect(event.error).toEqual({ code: 500, detail: "x" })
    expect(event.errorName).toBeUndefined()
  })

  it("flattens the cause chain", async () => {
    const { logger, wait, ingest } = makeLogger()
    const err = new Error("outer", { cause: new TypeError("inner") })
    logger.error("boom", { error: err })
    await wait()
    const event = firstOf(ingest)
    expect(event.errorCause).toBe("TypeError: inner")
  })

  it("caps deep cause chains", async () => {
    const { logger, wait, ingest } = makeLogger()
    let cause: unknown = undefined
    // Build a 7-deep chain; formatCauseChain keeps the nearest 5 causes.
    for (let i = 1; i <= 7; i++) {
      cause = new Error(`level-${i}`, { cause })
    }
    logger.error("boom", { error: cause })
    await wait()
    const event = firstOf(ingest)
    expect(event.error).toBe("level-7")
    expect(event.errorCause).toContain("level-6")
    expect(event.errorCause).not.toContain("level-1")
    expect(String(event.errorCause).split(" <- ").length).toBe(5)
  })

  it("truncates long stacks to MAX_ERROR_TEXT", async () => {
    const { logger, wait, ingest } = makeLogger()
    const err = new Error("boom")
    err.stack = "x".repeat(20_000)
    logger.error("boom", { error: err })
    await wait()
    const event = firstOf(ingest)
    expect(String(event.errorStack).length).toBe(8_000)
  })

  it("omits errorStack when the error has no stack", async () => {
    const { logger, wait, ingest } = makeLogger()
    const err = new Error("boom")
    err.stack = undefined as unknown as string
    logger.error("boom", { error: err })
    await wait()
    const event = firstOf(ingest)
    expect(event.errorStack).toBeUndefined()
  })

  it("does not override caller-provided error metadata", async () => {
    const { logger, wait, ingest } = makeLogger()
    logger.error("boom", { error: new Error("boom"), errorName: "Custom" })
    await wait()
    const event = firstOf(ingest)
    expect(event.errorName).toBe("Custom")
  })

  it("drops reserved attrs that would clobber the event schema", async () => {
    const { logger, wait, ingest } = makeLogger()
    logger.info("x", { _time: "2020-01-01T00:00:00.000Z", message: "overridden" })
    await wait()
    const event = firstOf(ingest)
    expect(event._time).not.toBe("2020-01-01T00:00:00.000Z")
    expect(event.message).toBe("x")
  })

  it("does not mutate the caller's attrs object", async () => {
    const { logger, wait, ingest } = makeLogger()
    const attrs = { error: new Error("boom"), status: 500 }
    const originalError = attrs.error
    logger.error("boom", attrs)
    await wait()
    expect(attrs.error).toBe(originalError)
    expect(attrs.status).toBe(500)
  })

  it("handles circular attrs without throwing", async () => {
    const { logger, wait, ingest } = makeLogger()
    const circular: Record<string, unknown> = {}
    circular.self = circular
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    logger.error("cycle", { circular })
    await wait()
    const event = firstOf(ingest)
    expect(event.circular).toBe(circular)
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("[unserializable context]"))
    spy.mockRestore()
  })

  it("carries request context onto emitted events", async () => {
    let captured: Promise<void> | undefined
    const logger = new Logger({
      token: "token",
      dataset: "dataset",
      waitUntil: (p) => { captured = p as Promise<void> },
      request: { method: "POST", path: "/api/x", cfRay: "ray-1", userAgent: "UA", ip: "1.2.3.4" },
    })
    logger.info("ctx")
    await captured
    const events = vi.mocked(axiom.ingestToAxiom).mock.calls[0][2] as Array<Record<string, unknown>>
    expect(events[0].cfRay).toBe("ray-1")
    expect(events[0].userAgent).toBe("UA")
    expect(events[0].ip).toBe("1.2.3.4")
  })
})
