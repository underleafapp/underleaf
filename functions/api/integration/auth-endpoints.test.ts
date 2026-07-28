import { describe, it, expect, beforeAll, afterEach, afterAll } from "vitest"
import { setupServer } from "msw/node"
import { handlers, testDb } from "@/test/msw-handlers"
import { http, HttpResponse } from "msw"

const server = setupServer(...handlers)

beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }))
afterEach(() => { server.resetHandlers(); testDb.reset() })
afterAll(() => server.close())

describe("Auth Endpoints", () => {
  it("GET /api/auth/me returns user when authenticated", async () => {
    testDb.users.set("api-user", { id: "api-user", email: "api@test.com", name: "API User", plan: "free" })
    testDb.currentUserId = "api-user"

    const res = await fetch("/api/auth/me", { credentials: "same-origin" })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data.user).not.toBeNull()
    expect(data.user.email).toBe("api@test.com")
    expect(data.user.plan).toBe("free")
  })

  it("GET /api/auth/me returns null user when not authenticated", async () => {
    const res = await fetch("/api/auth/me", { credentials: "same-origin" })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data.user).toBeNull()
  })

  it("POST /api/auth/signout clears user state", async () => {
    const res = await fetch("/api/auth/signout", { method: "POST", credentials: "same-origin" })
    expect(res.ok).toBe(true)
    expect(testDb.currentUserId).toContain("anonymous")
  })

  it("POST /api/auth/claim-session sets authenticated user", async () => {
    const res = await fetch("/api/auth/claim-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "session-123" }),
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    expect(testDb.currentUserId).toBe("authenticated-user")
  })

  it("GET /api/auth/me returns premium plan for premium users", async () => {
    testDb.users.set("prem-user", { id: "prem-user", email: "prem@test.com", name: "Premium", plan: "premium" })
    testDb.currentUserId = "prem-user"

    const res = await fetch("/api/auth/me", { credentials: "same-origin" })
    const data = await res.json() as any
    expect(data.user.plan).toBe("premium")
  })

  it("GET /api/auth/me with server error degrades gracefully", async () => {
    server.use(
      http.get("/api/auth/me", () => {
        return new HttpResponse(null, { status: 500 })
      }),
    )
    const res = await fetch("/api/auth/me", { credentials: "same-origin" })
    expect(res.ok).toBe(false)
  })
})
