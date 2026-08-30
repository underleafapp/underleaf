// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { onRequest } from "./log-vitals"

function makeContext(logger) {
  return {
    request: new Request("https://example.com/api/log-vitals"),
    env: {},
    data: { logger },
    params: {},
  } as any
}

function makeLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}

function post(body: unknown) {
  return new Request("https://example.com/api/log-vitals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

describe("log-vitals onRequest", () => {
  it("returns a CORS response for OPTIONS", async () => {
    const ctx = makeContext(makeLogger())
    ctx.request = new Request("https://example.com/api/log-vitals", { method: "OPTIONS" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(200)
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })

  it("returns 405 for GET", async () => {
    const ctx = makeContext(makeLogger())
    ctx.request = new Request("https://example.com/api/log-vitals", { method: "GET" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(405)
  })

  it("returns 400 when name or value is missing", async () => {
    const ctx = makeContext(makeLogger())
    ctx.request = post({ name: "LCP" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe("name and value are required")
  })

  it("logs the web vital with metadata", async () => {
    const logger = makeLogger()
    const ctx = makeContext(logger)
    ctx.request = post({ name: "LCP", value: 2500, rating: "good", delta: 10, id: "v1", route: "editor", url: "/home", userAgent: "ua" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(200)
    expect(logger.info).toHaveBeenCalledWith("web-vital", expect.objectContaining({
      vitalName: "LCP",
      vitalValue: 2500,
      vitalRating: "good",
      vitalId: "v1",
      vitalRoute: "editor",
      url: "/home",
    }))
  })

  it("returns 400 on invalid JSON", async () => {
    const logger = makeLogger()
    const ctx = makeContext(logger)
    ctx.request = new Request("https://example.com/api/log-vitals", { method: "POST", body: "bad" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(400)
  })
})
