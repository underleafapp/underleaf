// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { onRequest } from "./log-error"

function makeContext(logger) {
  return {
    request: new Request("https://example.com/api/log-error"),
    env: {},
    data: { logger },
    params: {},
  } as any
}

function makeLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}

function post(body: unknown) {
  return new Request("https://example.com/api/log-error", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

describe("log-error onRequest", () => {
  it("returns a CORS response for OPTIONS", async () => {
    const ctx = makeContext(makeLogger())
    ctx.request = new Request("https://example.com/api/log-error", { method: "OPTIONS" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(200)
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })

  it("returns 405 for GET", async () => {
    const ctx = makeContext(makeLogger())
    ctx.request = new Request("https://example.com/api/log-error", { method: "GET" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(405)
  })

  it("returns 400 when message is missing", async () => {
    const ctx = makeContext(makeLogger())
    ctx.request = post({ stack: "no message" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe("message is required")
  })

  it("logs the error with metadata", async () => {
    const logger = makeLogger()
    const ctx = makeContext(logger)
    ctx.request = new Request("https://example.com/api/log-error", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": "9.9.9.9",
        "cf-ray": "ray-xyz",
      },
      body: JSON.stringify({
        message: "client crashed",
        name: "TypeError",
        stack: "at x",
        cause: "RangeError: too deep",
        componentStack: "in App",
        url: "/new",
        userAgent: "ua",
        timestamp: 123,
        traceId: "tr",
      }),
    })
    const res = await onRequest(ctx)
    expect(res.status).toBe(200)
    expect(logger.error).toHaveBeenCalledWith("client crashed", expect.objectContaining({
      name: "TypeError",
      stack: "at x",
      cause: "RangeError: too deep",
      componentStack: "in App",
      url: "/new",
      clientTraceId: "tr",
      ip: "9.9.9.9",
      cfRay: "ray-xyz",
    }))
  })

  it("returns 400 on invalid JSON", async () => {
    const logger = makeLogger()
    const ctx = makeContext(logger)
    ctx.request = new Request("https://example.com/api/log-error", { method: "POST", body: "bad" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(400)
  })
})
