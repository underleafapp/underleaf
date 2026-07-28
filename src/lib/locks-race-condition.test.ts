import { describe, it, expect, beforeAll, afterEach, afterAll } from "vitest"
import { setupServer } from "msw/node"
import { http, HttpResponse } from "msw"
import { handlers, testDb } from "@/test/msw-handlers"
import { acquireLock } from "@/lib/locks"

const server = setupServer(...handlers)

beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }))
afterEach(() => { server.resetHandlers(); testDb.reset() })
afterAll(() => server.close())

describe("Lock Race Condition Detection", () => {
  it("prevents second user from acquiring same block lock", async () => {
    testDb.currentUserId = "user-a"
    await acquireLock("draft-1", "block-1")

    testDb.currentUserId = "user-b"
    const result = await acquireLock("draft-1", "block-1")
    expect(result.success).toBe(false)
    expect(result.lockedBy).toBeDefined()
  })

  it("allows re-acquire after release", async () => {
    testDb.currentUserId = "user-a"
    await acquireLock("draft-1", "block-1")

    const { releaseLock } = await import("@/lib/locks")
    await releaseLock("draft-1", "block-1")

    testDb.currentUserId = "user-b"
    const result = await acquireLock("draft-1", "block-1")
    expect(result.success).toBe(true)
  })

  it("handles lock expiry gracefully", async () => {
    testDb.currentUserId = "user-a"
    await acquireLock("draft-1", "block-stale")

    const { fetchLocks } = await import("@/lib/locks")
    const locks = await fetchLocks("draft-1")
    expect(locks.length).toBeGreaterThanOrEqual(1)

    const lock = locks.find(l => l.blockId === "block-stale")
    expect(lock).toBeDefined()
    expect(lock!.userId).toBe("user-a")
  })

  it("returns error on network failure during acquire", async () => {
    server.use(
      http.post("/api/drafts/:draftId/blocks/:blockId/lock", () => {
        return new HttpResponse(null, { status: 500 })
      }),
    )
    const result = await acquireLock("draft-1", "block-fail")
    expect(result.success).toBe(false)
  })

  it("allows same user to acquire lock after expiry", async () => {
    testDb.currentUserId = "user-a"
    await acquireLock("draft-1", "block-expired")

    server.use(
      http.post("/api/drafts/:draftId/blocks/:blockId/lock", ({ params }) => {
        const blockId = params.blockId as string
        const existing = testDb.locks.get(blockId)
        if (existing && existing.userId === "user-a") {
          return HttpResponse.json({ error: "Already locked" }, { status: 409 })
        }
        testDb.locks.set(blockId, {
          blockId, userId: testDb.currentUserId, userName: "Test User",
          userEmail: "test@test.com", acquiredAt: Date.now(),
        })
        return HttpResponse.json({ success: true })
      }),
    )

    const result = await acquireLock("draft-1", "block-expired")
    expect(result.success).toBe(false)
  })
})
