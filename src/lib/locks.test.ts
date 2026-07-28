import { describe, it, expect, vi, beforeEach } from "vitest"
import { acquireLock, releaseLock, fetchLocks } from "./locks"

vi.mock("@/lib/utils", () => ({
  getUserId: () => "test-user-id",
}))

function mockFetchOnce(status: number, body: unknown, ok?: boolean) {
  globalThis.fetch = vi.fn().mockResolvedValue({
    ok: ok !== undefined ? ok : (status >= 200 && status < 300),
    status,
    json: () => Promise.resolve(body),
  } as Response)
}

function mockFetchError(error: Error) {
  globalThis.fetch = vi.fn().mockRejectedValue(error)
}

describe("locks", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("acquireLock", () => {
    it("returns success when lock is acquired", async () => {
      mockFetchOnce(200, {})
      const result = await acquireLock("draft-1", "block-1")
      expect(result.success).toBe(true)
      expect(result.lockedBy).toBeUndefined()
    })

    it("returns lockedBy when 409 conflict", async () => {
      mockFetchOnce(409, {
        error: "Block is locked",
        lockedBy: { id: "user2", name: "Alice", email: "alice@test.com" },
      })
      const result = await acquireLock("draft-1", "block-1")
      expect(result.success).toBe(false)
      expect(result.lockedBy).toEqual({ id: "user2", name: "Alice", email: "alice@test.com" })
    })

    it("returns success false when other error", async () => {
      mockFetchOnce(500, {}, false)
      const result = await acquireLock("draft-1", "block-1")
      expect(result.success).toBe(false)
    })

    it("sends POST with correct URL and headers", async () => {
      mockFetchOnce(200, {})
      await acquireLock("draft-1", "block-1")
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/drafts/draft-1/blocks/block-1/lock"),
        expect.objectContaining({
          method: "POST",
          credentials: "same-origin",
        }),
      )
    })

    it("includes x-user-id header", async () => {
      mockFetchOnce(200, {})
      await acquireLock("draft-1", "block-1")
      const headers = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].headers
      expect(headers["x-user-id"]).toBe("test-user-id")
    })

    it("handles network error", async () => {
      mockFetchError(new Error("Network error"))
      const result = await acquireLock("draft-1", "block-1")
      expect(result.success).toBe(false)
    })
  })

  describe("releaseLock", () => {
    it("returns true on successful release", async () => {
      mockFetchOnce(200, {})
      const result = await releaseLock("draft-1", "block-1")
      expect(result).toBe(true)
    })

    it("returns false on failed release", async () => {
      mockFetchOnce(500, {}, false)
      const result = await releaseLock("draft-1", "block-1")
      expect(result).toBe(false)
    })

    it("sends DELETE request", async () => {
      mockFetchOnce(200, {})
      await releaseLock("draft-1", "block-1")
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/drafts/draft-1/blocks/block-1/lock"),
        expect.objectContaining({ method: "DELETE" }),
      )
    })
  })

  describe("fetchLocks", () => {
    it("returns locks array on success", async () => {
      const locks = [
        { blockId: "b1", userId: "u1", userName: "Alice", userEmail: "a@t.com", acquiredAt: 100 },
        { blockId: "b2", userId: "u2", userName: "Bob", userEmail: "b@t.com", acquiredAt: 200 },
      ]
      mockFetchOnce(200, { locks })
      const result = await fetchLocks("draft-1")
      expect(result).toEqual(locks)
    })

    it("returns empty array when no locks", async () => {
      mockFetchOnce(200, { locks: [] })
      const result = await fetchLocks("draft-1")
      expect(result).toEqual([])
    })

    it("returns empty array on error response", async () => {
      mockFetchOnce(500, {}, false)
      const result = await fetchLocks("draft-1")
      expect(result).toEqual([])
    })

    it("returns empty array when response is malformed", async () => {
      mockFetchOnce(200, {})
      const result = await fetchLocks("draft-1")
      expect(result).toEqual([])
    })

    it("returns empty array on JSON parse error", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.reject(new Error("Invalid JSON")),
      } as unknown as Response)
      const result = await fetchLocks("draft-1")
      expect(result).toEqual([])
    })

    it("sends GET to correct URL", async () => {
      mockFetchOnce(200, { locks: [] })
      await fetchLocks("draft-1")
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/drafts/draft-1/locks"),
        expect.objectContaining({
          headers: expect.objectContaining({ "x-user-id": "test-user-id" }),
        }),
      )
    })
  })
})
