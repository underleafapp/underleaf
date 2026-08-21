// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { isRateLimited } from "./rate-limit"

function makeDb(options: {
  changes?: number
  windowStart?: number | null
  runError?: Error
  firstError?: Error
} = {}) {
  const run = options.runError
    ? vi.fn().mockRejectedValue(options.runError)
    : vi.fn().mockResolvedValue({ meta: { changes: options.changes ?? 1 } })
  const first = options.firstError
    ? vi.fn().mockRejectedValue(options.firstError)
    : vi.fn().mockResolvedValue(
      options.windowStart === undefined || options.windowStart === null
        ? null
        : { window_start: options.windowStart },
    )
  const bind = vi.fn().mockReturnValue({ run, first })
  const prepare = vi.fn().mockReturnValue({ bind })
  return { db: { prepare } as unknown as D1Database, prepare, bind, run, first }
}

describe("isRateLimited fragile boundaries", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-20T12:00:00.000Z"))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("binds an atomic window reset using the exact type and identity", async () => {
    const { db, bind } = makeDb({ changes: 1 })
    const now = Date.now()

    await expect(isRateLimited(db, "user-1", 30, 60, "api")).resolves.toEqual({
      limited: false,
      retryAfter: null,
    })

    expect(bind).toHaveBeenNthCalledWith(
      1,
      "ratelimit:api:user-1",
      now,
      now + 240_000,
      now - 60_000,
      now - 60_000,
      now,
      now + 240_000,
      now - 60_000,
      30,
    )
  })

  it("computes retryAfter from the persisted window start", async () => {
    const now = Date.now()
    const { db, bind } = makeDb({ changes: 0, windowStart: now - 15_250 })

    const result = await isRateLimited(db, "1.2.3.4", 5, 60, "ocr")

    expect(result).toEqual({ limited: true, retryAfter: 45 })
    expect(bind).toHaveBeenNthCalledWith(2, "ratelimit:ocr:1.2.3.4")
  })

  it("rounds a fractional remaining window up and never returns zero", async () => {
    const now = Date.now()
    const { db } = makeDb({ changes: 0, windowStart: now - 59_001 })

    await expect(isRateLimited(db, "u", 1, 60, "api")).resolves.toEqual({
      limited: true,
      retryAfter: 1,
    })
  })

  it("clamps retryAfter to one for a stale blocked row", async () => {
    const now = Date.now()
    const { db } = makeDb({ changes: 0, windowStart: now - 120_000 })

    await expect(isRateLimited(db, "u", 1, 60, "api")).resolves.toEqual({
      limited: true,
      retryAfter: 1,
    })
  })

  it("falls back to a full period when the blocked row disappears before lookup", async () => {
    const { db } = makeDb({ changes: 0, windowStart: null })

    await expect(isRateLimited(db, "u", 2, 90, "api")).resolves.toEqual({
      limited: true,
      retryAfter: 90,
    })
  })

  it("fails open when the atomic write fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const { db } = makeDb({ runError: new Error("D1 unavailable") })

    await expect(isRateLimited(db, "u", 2, 60, "api")).resolves.toEqual({
      limited: false,
      retryAfter: null,
    })
    expect(errorSpy).toHaveBeenCalledWith("[rate-limit] error:", expect.any(Error))
  })

  it("fails open when retry metadata lookup fails after the upsert is blocked", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const { db } = makeDb({ changes: 0, firstError: new Error("read failed") })

    await expect(isRateLimited(db, "u", 2, 60, "api")).resolves.toEqual({
      limited: false,
      retryAfter: null,
    })
    expect(errorSpy).toHaveBeenCalled()
  })
})
