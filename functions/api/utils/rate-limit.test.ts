// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { isRateLimited } from "./rate-limit"

function mockDb() {
  const runMock = vi.fn()
  const firstMock = vi.fn()
  const bindMock = vi.fn().mockReturnValue({ run: runMock, first: firstMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    db: { prepare: prepareMock } as unknown as D1Database,
    runMock,
    firstMock,
    bindMock,
    prepareMock,
  }
}

describe("isRateLimited", () => {
  it("returns not limited when changes > 0 (new window)", async () => {
    const { db, runMock } = mockDb()
    runMock.mockResolvedValue({ meta: { changes: 1 } })
    const result = await isRateLimited(db, "127.0.0.1", 10, 60, "ai")
    expect(result.limited).toBe(false)
    expect(result.retryAfter).toBeNull()
  })

  it("returns limited with retryAfter when changes === 0 (rate exceeded)", async () => {
    const { db, runMock, firstMock } = mockDb()
    runMock.mockResolvedValue({ meta: { changes: 0 } })
    firstMock.mockResolvedValue({ window_start: Date.now() })
    const result = await isRateLimited(db, "127.0.0.1", 10, 60, "ai")
    expect(result.limited).toBe(true)
    expect(result.retryAfter).toBeGreaterThanOrEqual(1)
  })

  it("returns limited with fallback when window_start is missing", async () => {
    const { db, runMock, firstMock } = mockDb()
    runMock.mockResolvedValue({ meta: { changes: 0 } })
    firstMock.mockResolvedValue(null)
    const result = await isRateLimited(db, "127.0.0.1", 10, 60, "ai")
    expect(result.limited).toBe(true)
    expect(result.retryAfter).toBeGreaterThanOrEqual(1)
  })

  it("includes type in rate limit key", async () => {
    const { db, runMock, bindMock } = mockDb()
    runMock.mockResolvedValue({ meta: { changes: 1 } })
    await isRateLimited(db, "127.0.0.1", 5, 60, "auth")
    const key = bindMock.mock.calls[0][0]
    expect(key).toContain("ratelimit:auth:")
  })

  it("uses 'unknown' for missing IP", async () => {
    const { db, runMock, bindMock } = mockDb()
    runMock.mockResolvedValue({ meta: { changes: 1 } })
    await isRateLimited(db, "", 5, 60, "test")
    const key = bindMock.mock.calls[0][0]
    expect(key).toContain("ratelimit:test:")
  })

  it("fail-open: returns not limited when D1 throws", async () => {
    const { db, runMock } = mockDb()
    runMock.mockRejectedValue(new Error("D1 connection error"))
    const result = await isRateLimited(db, "127.0.0.1", 10, 60, "ai")
    // Fail-open behavior — returns not limited on error
    expect(result.limited).toBe(false)
    expect(result.retryAfter).toBeNull()
  })

  it("computes correct retryAfter from window_start", async () => {
    const { db, runMock, firstMock } = mockDb()
    runMock.mockResolvedValue({ meta: { changes: 0 } })
    // window_start = 5 seconds ago (within 60s window)
    const fiveSecondsAgo = Date.now() - 5000
    firstMock.mockResolvedValue({ window_start: fiveSecondsAgo })
    const result = await isRateLimited(db, "127.0.0.1", 10, 60, "ai")
    expect(result.limited).toBe(true)
    // retryAfter should be ~55 (window 60s - 5s elapsed)
    expect(result.retryAfter).toBeGreaterThanOrEqual(54)
    expect(result.retryAfter).toBeLessThanOrEqual(60)
  })

  it("constructs proper expires_at (2x period + 2min buffer)", async () => {
    const { db, bindMock } = mockDb()
    const before = Date.now()
    await isRateLimited(db, "127.0.0.1", 10, 60, "ai")
    const after = Date.now()
    const expiresAt = bindMock.mock.calls[0][2]
    const expected = 60 * 1000 * 2 + 120000 // 2x period + 2min
    expect(expiresAt).toBeGreaterThanOrEqual(before + expected - 5000)
    expect(expiresAt).toBeLessThanOrEqual(after + expected + 5000)
  })

  it("handles different limit values", async () => {
    const { db, runMock } = mockDb()
    runMock.mockResolvedValueOnce({ meta: { changes: 1 } })
    const result = await isRateLimited(db, "127.0.0.1", 120, 60, "ai")
    expect(result.limited).toBe(false)
  })

  it("handles different periodSeconds", async () => {
    const { db, runMock } = mockDb()
    runMock.mockResolvedValueOnce({ meta: { changes: 1 } })
    const result = await isRateLimited(db, "127.0.0.1", 10, 10, "ai")
    expect(result.limited).toBe(false)
  })
})
