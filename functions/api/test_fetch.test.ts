// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { onRequest } from "./test_fetch"

vi.mock("./utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as rateLimit from "./utils/rate-limit"

function makeContext() {
  return {
    request: new Request("https://example.com/api/test_fetch", {
      headers: { "CF-Connecting-IP": "1.2.3.4" },
    }),
    env: { DB: {} as D1Database, AGENT_SESSIONS: {} as KVNamespace },
    data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
    params: {},
    waitUntil: vi.fn(),
  } as any
}

describe("test_fetch diagnostic endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("rate limits before making outbound requests", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 17 })
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    const response = await onRequest(makeContext())

    expect(response.status).toBe(429)
    expect(response.headers.get("Retry-After")).toBe("17")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("uses unknown when Cloudflare does not provide a connecting IP", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
    const context = makeContext()
    context.request = new Request("https://example.com/api/test_fetch")

    await onRequest(context)

    expect(rateLimit.isRateLimited).toHaveBeenCalledWith(context.env.DB, "unknown", 30, 60, "api")
  })

  it("reports both upstream status codes without requiring 2xx responses", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
    vi.stubGlobal("fetch", fetchMock)

    const response = await onRequest(makeContext())
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({ googleStatus: 503, groqStatus: 429, message: "Outbound fetch works!" })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://generativelanguage.googleapis.com/",
      "https://api.groq.com/",
    ])
  })

  it("does not call the second upstream when the first fetch throws", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("network down"))
    vi.stubGlobal("fetch", fetchMock)
    const context = makeContext()

    const response = await onRequest(context)

    expect(response.status).toBe(500)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(await response.json()).toEqual({ error: "Fetch test failed" })
    expect(context.data.logger.error).toHaveBeenCalledWith("Fetch failed", { error: expect.any(Error) })
  })

  it("returns 500 if the second upstream fails after the first succeeds", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockRejectedValueOnce(new Error("groq unavailable"))
    vi.stubGlobal("fetch", fetchMock)

    const response = await onRequest(makeContext())

    expect(response.status).toBe(500)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("measures duration using the endpoint clock", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-20T12:00:00Z"))
    const fetchMock = vi.fn()
      .mockImplementationOnce(async () => {
        vi.setSystemTime(new Date("2026-08-20T12:00:00.125Z"))
        return new Response(null, { status: 200 })
      })
      .mockImplementationOnce(async () => {
        vi.setSystemTime(new Date("2026-08-20T12:00:00.400Z"))
        return new Response(null, { status: 204 })
      })
    vi.stubGlobal("fetch", fetchMock)

    const response = await onRequest(makeContext())
    const body = await response.json()

    expect(body.duration).toBe(400)
  })
})
