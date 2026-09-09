// @vitest-environment node
import { describe, expect, it } from "vitest"
import { app } from "./[[route]]"
import { onRequest as pagesMiddleware } from "./_middleware"

describe("Hono API catch-all", () => {
  it("mounts legacy handlers with trace headers", async () => {
    const response = await app.request("https://example.com/api/health", {}, {
      APP_ENV: "test",
    } as never)

    expect(response.status).toBe(200)
    expect((await response.json()).status).toBe("ok")
    expect(response.headers.get("x-trace-id")).toMatch(/^[0-9a-f]{32}$/)
    expect(response.headers.get("traceparent")).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/)
    expect(response.headers.get("Server-Timing")).toMatch(/^total;dur=\d+$/)
  })

  it("preserves CORS and auth contracts on mounted dynamic routes", async () => {
    const response = await app.request("https://example.com/api/drafts/metadata", {
      method: "PATCH",
      headers: { Origin: "https://app.underleaf.xyz", "Content-Type": "application/json" },
      body: JSON.stringify({ ids: ["draft-1"], starred: true }),
    }, {
      DB: { prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes: 1 } }) }) }) },
    } as never)

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: "Authentication required" })
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://app.underleaf.xyz")
  })

  it("mounts session queue, turns, and agent cancellation routes", async () => {
    const queueRes = await app.request("https://example.com/api/sessions/test-session/queue", {}, {
      DB: { prepare: () => ({ bind: () => ({ first: async () => null, run: async () => ({}) }) }) },
    } as never)
    expect(queueRes.status).toBe(401)

    const turnRes = await app.request("https://example.com/api/sessions/test-session/turns/turn-123", {}, {
      DB: { prepare: () => ({ bind: () => ({ first: async () => null, run: async () => ({}) }) }) },
    } as never)
    expect(turnRes.status).toBe(401)

    const cancelRes = await app.request("https://example.com/api/agent/test-session/turns/turn-123/cancel", {
      method: "POST",
    }, {
      DB: { prepare: () => ({ bind: () => ({ first: async () => null, run: async () => ({}) }) }) },
    } as never)
    expect(cancelRes.status).toBe(401)
  })

  it("returns 404 for an unmounted API path while retaining observability headers", async () => {
    const response = await app.request("https://example.com/api/not-a-route", {}, {} as never)
    expect(response.status).toBe(404)
    expect(response.headers.get("x-trace-id")).toBeTruthy()
  })

  it("routes through Hono when Pages middleware precedes a sibling function", async () => {
    const response = await pagesMiddleware({
      request: new Request("https://example.com/api/health"),
      env: { APP_ENV: "test" },
      data: {},
      functionPath: "/api/health",
      waitUntil: () => undefined,
      next: async () => new Response("legacy", { status: 500 }),
    })
    expect(response.status).toBe(200)
    expect((await response.json()).name).toBe("underleaf")
  })
})
