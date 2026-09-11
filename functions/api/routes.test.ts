// @vitest-environment node
import { describe, expect, it } from "vitest"
import { createApiTestApp, createFakeR2 } from "./testing"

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

  it("returns one method error with route-derived Allow metadata", async () => {
    const api = createApiTestApp()
    const response = await api.request("https://example.com/api/auth/signout", { method: "GET" })

    expect(response.status).toBe(405)
    expect(response.headers.get("Allow")).toBe("POST")
    expect((await response.json())).toMatchObject({ code: "METHOD_NOT_ALLOWED" })
  })

  it("keeps 404s traceable and uses the stable problem envelope", async () => {
    const api = createApiTestApp()
    const response = await api.request("https://example.com/api/does-not-exist")

    expect(response.status).toBe(404)
    expect(response.headers.get("x-trace-id")).toMatch(/^[0-9a-f]{32}$/)
    expect(await response.json()).toMatchObject({ error: "Not Found", code: "NOT_FOUND" })
  })
})

