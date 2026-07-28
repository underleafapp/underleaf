import { describe, it, expect, vi, beforeAll, afterEach, afterAll, beforeEach } from "vitest"
import { setupServer } from "msw/node"
import { http, HttpResponse } from "msw"
import { handlers, testDb } from "@/test/msw-handlers"
import { claimSession, getInitialAuthCheck, resetInitialAuthCheck } from "@/lib/auth"

const server = setupServer(...handlers)

beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }))
afterEach(() => { server.resetHandlers(); testDb.reset() })
afterAll(() => server.close())

describe("Flow 4: Auth + Session Migration", () => {
  beforeEach(() => {
    localStorage.clear()
    resetInitialAuthCheck()
  })

  it("claimSession sets current user", async () => {
    await claimSession("test-session-token")
    expect(testDb.currentUserId).toBe("authenticated-user")
    expect(testDb.users.has("authenticated-user")).toBe(true)
  })

  it("getInitialAuthCheck returns user when authenticated", async () => {
    resetInitialAuthCheck()
    testDb.users.set("test-user", { id: "test-user", email: "user@test.com", name: "User", plan: "free" })
    testDb.currentUserId = "test-user"

    const user = await getInitialAuthCheck()
    expect(user).not.toBeNull()
    expect(user!.email).toBe("user@test.com")
  })

  it("getInitialAuthCheck returns null when unauthenticated", async () => {
    resetInitialAuthCheck()
    testDb.currentUserId = "no-user"
    const user = await getInitialAuthCheck()
    expect(user).toBeNull()
  })

  it("getInitialAuthCheck caches result", async () => {
    resetInitialAuthCheck()
    testDb.users.set("cached-user", { id: "cached-user", email: "cached@test.com", name: "Cached", plan: "free" })
    testDb.currentUserId = "cached-user"

    const first = await getInitialAuthCheck()
    const second = await getInitialAuthCheck()
    expect(first!.id).toBe("cached-user")
    expect(second!.id).toBe(first!.id)
  })
})

describe("Flow 5: Subscription Webhook", () => {
  it("activates subscription and updates user plan", async () => {
    testDb.users.set("sub-user", { id: "sub-user", email: "sub@test.com", name: "Sub", plan: "free" })

    const res = await fetch("/api/payments/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "subscription.active",
        data: { object: { id: "wh_001", metadata: { userId: "sub-user" }, customer: "cus_001", status: "active" } },
      }),
    })
    expect(res.ok).toBe(true)

    const sub = testDb.subscriptions.get("sub-user")
    expect(sub).toBeDefined()
    expect(sub!.plan).toBe("premium")
    expect(sub!.status).toBe("active")

    const user = testDb.users.get("sub-user")
    expect(user!.plan).toBe("premium")
  })

  it("handles idempotent webhooks", async () => {
    const payload = {
      type: "subscription.active",
      data: { object: { id: "wh_idempotent", metadata: { userId: "idem-user" }, customer: "cus_002", status: "active" } },
    }
    const first = await fetch("/api/payments/webhook", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
    expect(first.ok).toBe(true)

    const second = await fetch("/api/payments/webhook", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
    expect(second.ok).toBe(true)

    const subs = Array.from(testDb.subscriptions.values()).filter(s => s.userId === "idem-user")
    expect(subs).toHaveLength(1)
  })

  it("cancels subscription and resets plan", async () => {
    testDb.users.set("cancel-user", { id: "cancel-user", email: "cancel@test.com", name: "Cancel", plan: "premium" })
    testDb.subscriptions.set("cancel-user", { userId: "cancel-user", status: "active", plan: "premium" })

    const res = await fetch("/api/payments/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "subscription.cancelled",
        data: { object: { id: "wh_cancel", metadata: { userId: "cancel-user" } } },
      }),
    })
    expect(res.ok).toBe(true)

    const sub = testDb.subscriptions.get("cancel-user")
    expect(sub!.status).toBe("cancelled")

    const user = testDb.users.get("cancel-user")
    expect(user!.plan).toBe("free")
  })
})
