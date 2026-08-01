// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { onRequest } from "./log"

function makeContext(logger) {
  return {
    request: new Request("https://example.com/api/log"),
    env: {},
    data: { logger },
    params: {},
  } as any
}

function makeLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}

function post(body: unknown) {
  return new Request("https://example.com/api/log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

describe("log onRequest", () => {
  it("returns a CORS response for OPTIONS", async () => {
    const ctx = makeContext(makeLogger())
    ctx.request = new Request("https://example.com/api/log", { method: "OPTIONS" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(200)
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })

  it("returns 405 for non-POST methods", async () => {
    const ctx = makeContext(makeLogger())
    ctx.request = new Request("https://example.com/api/log", { method: "GET" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(405)
  })

  it("returns 400 when events array is missing or empty", async () => {
    const ctx = makeContext(makeLogger())
    ctx.request = post({ events: [] })
    const res = await onRequest(ctx)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe("events array is required")
  })

  it("forwards events to the matching logger level", async () => {
    const logger = makeLogger()
    const ctx = makeContext(logger)
    ctx.request = post({
      events: [
        { level: "error", message: "boom", timestamp: 1, url: "u", userAgent: "ua", context: { ref: "x" } },
        { level: "warn", message: "careful" },
        { level: "info", message: "ok" },
      ],
      traceId: "trace-1",
      environment: "production",
    })
    const res = await onRequest(ctx)
    expect(res.status).toBe(200)
    expect(logger.error).toHaveBeenCalledWith("boom", expect.objectContaining({ ref: "x", clientTraceId: "trace-1" }))
    expect(logger.warn).toHaveBeenCalledWith("careful", expect.anything())
    expect(logger.info).toHaveBeenCalledWith("ok", expect.anything())
  })

  it("returns 400 on invalid JSON body without error-logging the request", async () => {
    const logger = makeLogger()
    const ctx = makeContext(logger)
    ctx.request = new Request("https://example.com/api/log", {
      method: "POST",
      body: "not json",
    })
    const res = await onRequest(ctx)
    expect(res.status).toBe(400)
    expect(logger.error).not.toHaveBeenCalled()
  })

  it("returns 400 when the events array exceeds the item limit", async () => {
    const logger = makeLogger()
    const ctx = makeContext(logger)
    ctx.request = post({
      events: Array.from({ length: 21 }, (_, i) => ({ level: "info", message: `m${i}` })),
    })
    const res = await onRequest(ctx)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toContain("limit")
  })

  it("truncates long event messages", async () => {
    const logger = makeLogger()
    const ctx = makeContext(logger)
    ctx.request = post({
      events: [{ level: "info", message: "x".repeat(20_000) }],
    })
    const res = await onRequest(ctx)
    expect(res.status).toBe(200)
    const arg = logger.info.mock.calls[0][0]
    expect(arg.length).toBeLessThanOrEqual(8000)
  })
})
