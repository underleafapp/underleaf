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
