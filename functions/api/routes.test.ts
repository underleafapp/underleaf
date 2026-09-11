// @vitest-environment node
import { describe, expect, it, vi } from "vitest"
import { createApiTestApp, createFakeR2 } from "./testing"
import { Logger } from "./utils/logger"

const apiWithFailureRoute = createApiTestApp()
apiWithFailureRoute.app.get("/api/__test-error", () => {
  throw new Error("test failure")
})

describe("native Hono API routing", () => {
  it("answers preflight once at the shared CORS boundary", async () => {
    const api = createApiTestApp({ DATA_BUCKET: createFakeR2() })
    const response = await api.request("https://example.com/api/drafts/metadata", {
      method: "OPTIONS",
      headers: { Origin: "https://app.underleaf.xyz" },
    })

    expect(response.status).toBe(200)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://app.underleaf.xyz")
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true")
    expect(response.headers.get("x-trace-id")).toMatch(/^[0-9a-f]{32}$/)
  })

  it.each([
    ["/api/auth/signout", "GET", "POST"],
    ["/api/drafts", "PATCH", "GET, DELETE"],
    ["/api/drafts/metadata", "GET", "PATCH"],
    ["/api/drafts/draft-1", "POST", "GET, PUT, DELETE"],
    ["/api/sessions/session-1/queue", "DELETE", "GET, POST"],
    ["/api/sessions/session-1/queue/submission-1", "GET", "PATCH, DELETE, POST"],
    ["/api/templates", "DELETE", "GET, POST"],
    ["/api/agent", "GET", "POST"],
  ])("returns one 405 with the registered Allow set for %s", async (path, method, allow) => {
    const api = createApiTestApp()
    const response = await api.request(`https://example.com${path}`, { method })

    expect(response.status).toBe(405)
    expect(response.headers.get("Allow")).toBe(allow)
    expect((await response.json())).toMatchObject({ code: "METHOD_NOT_ALLOWED" })
  })

  it("keeps 404s traceable and uses the stable problem envelope", async () => {
    const api = createApiTestApp()
    const response = await api.request("https://example.com/api/does-not-exist")

    expect(response.status).toBe(404)
    expect(response.headers.get("x-trace-id")).toMatch(/^[0-9a-f]{32}$/)
    expect(await response.json()).toMatchObject({ error: "Not Found", code: "NOT_FOUND" })
  })

  it("ends the request span exactly once when a handler throws", async () => {
    const endSpan = vi.spyOn(Logger.prototype, "endSpan")

    const response = await apiWithFailureRoute.request("https://example.com/api/__test-error")

    expect(response.status).toBe(500)
    expect(response.headers.get("x-trace-id")).toMatch(/^[0-9a-f]{32}$/)
    expect(endSpan).toHaveBeenCalledTimes(1)
    endSpan.mockRestore()
  })
})
