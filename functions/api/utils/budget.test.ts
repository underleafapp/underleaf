// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { reserveBudget, releaseBudget, settleBudget, getBudgetStatus, getBudgetRetryAfter, getWeekKey } from "./budget"

function mockDb() {
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const allMock = vi.fn().mockResolvedValue({ results: [] })
  const bindMock = vi.fn().mockReturnValue({ run: runMock, first: vi.fn(), all: allMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    DB: { prepare: prepareMock } as unknown as D1Database,
    runMock,
    allMock,
    bindMock,
    prepareMock,
  }
}

describe("reserveBudget", () => {
  it("reserves all applicable tiers", async () => {
    const { DB, runMock } = mockDb()
    const result = await reserveBudget({ DB }, "premium", "user1")
    expect(result).toEqual({ totalReserved: true, freeReserved: false, userReserved: true, premiumDailyReserved: true, freeWeeklyReserved: false, failure: undefined })
    expect(runMock).toHaveBeenCalled()
  })

  it("returns false when total budget is exhausted", async () => {
    const { DB, runMock } = mockDb()
    runMock.mockResolvedValueOnce({ meta: { changes: 0 } })
    const result = await reserveBudget({ DB }, "premium", "user1")
    expect(result.failure).toBe("total")
    expect(result.totalReserved).toBe(false)
  })

  it("reserves from free tier for free users", async () => {
    const { DB, runMock } = mockDb()
    runMock
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // total
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // free
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // per-user (daily)
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // per-user (weekly)
    const result = await reserveBudget({ DB }, "free", "user1")
    expect(result.failure).toBeUndefined()
    expect(result.freeWeeklyReserved).toBe(true)
  })

  it("blocks free users when the weekly cap is exhausted even if daily budget remains", async () => {
    const { DB, runMock } = mockDb()
    runMock
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // total succeeds
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // free succeeds
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // daily user succeeds
      .mockResolvedValueOnce({ meta: { changes: 0 } }) // weekly user fails
    const result = await reserveBudget({ DB }, "free", "user1")
    expect(result.failure).toBe("user-weekly")
    expect(result.userReserved).toBe(true)
    expect(result.freeWeeklyReserved).toBe(false)
  })

  it("rolls back total reservation when free tier is exhausted", async () => {
    const { DB, runMock } = mockDb()
    runMock
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // total succeeds
      .mockResolvedValueOnce({ meta: { changes: 0 } }) // free fails
    const result = await reserveBudget({ DB }, "free", "user1")
    expect(result.failure).toBe("free")
    expect(result.totalReserved).toBe(true)
  })

  it("rolls back total and free when per-user limit is exhausted", async () => {
    const { DB, runMock } = mockDb()
    runMock
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // total succeeds
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // free succeeds
      .mockResolvedValueOnce({ meta: { changes: 0 } }) // per-user fails
    const result = await reserveBudget({ DB }, "free", "user1")
    expect(result.failure).toBe("user")
    expect(result.userReserved).toBe(false)
  })

  it("rolls back total when per-user limit exhausted for premium", async () => {
    const { DB, runMock } = mockDb()
    runMock
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // total succeeds
      .mockResolvedValueOnce({ meta: { changes: 0 } }) // per-user fails
    const result = await reserveBudget({ DB }, "premium", "user1")
    expect(result.failure).toBe("user")
    expect(result.totalReserved).toBe(true)
  })

  it("works without userId", async () => {
    const { DB, runMock } = mockDb()
    runMock.mockResolvedValueOnce({ meta: { changes: 1 } })
    const result = await reserveBudget({ DB }, "premium")
    expect(result.failure).toBeUndefined()
    // Only total reservation (no per-user)
    expect(runMock).toHaveBeenCalledTimes(1)
  })

  it("uses custom estimated amount", async () => {
    const { DB, bindMock } = mockDb()
    const result = await reserveBudget({ DB }, "premium", "user1", 100000)
    expect(result.failure).toBeUndefined()
    // bindMock is called with params: date, tier, amount, now, amount, now, amount, limit
    const bindCalls = bindMock.mock.calls
    expect(bindCalls[0][2]).toBe(100000)
  })

  it("keys premium per-user budget by week while total stays daily", async () => {
    const { DB, bindMock } = mockDb()
    await reserveBudget({ DB }, "premium", "user1")
    const bindCalls = bindMock.mock.calls
    // 1st call: total tier on the daily key
    expect(bindCalls[0][1]).toBe("total")
    expect(bindCalls[0][0]).not.toContain("-W")
    // 2nd call: premium user weekly tier with the 5M limit
    expect(bindCalls[1][1]).toBe("user:user1")
    expect(bindCalls[1][0]).toBe(getWeekKey())
    expect(bindCalls[1][7]).toBe(5_000_000)
    // 3rd call: premium user daily tier with the 900K limit on the daily key
    expect(bindCalls[2][1]).toBe("user:user1")
    expect(bindCalls[2][0]).not.toContain("-W")
    expect(bindCalls[2][7]).toBe(900_000)
  })

  it("keys free per-user budget by day and week", async () => {
    const { DB, bindMock } = mockDb()
    await reserveBudget({ DB }, "free", "user1")
    const bindCalls = bindMock.mock.calls
    // 2nd call: shared free tier on the daily key
    expect(bindCalls[1][1]).toBe("free")
    expect(bindCalls[1][0]).not.toContain("-W")
    // 3rd call: free user daily tier with the 300K limit on the daily key
    expect(bindCalls[2][1]).toBe("user:user1")
    expect(bindCalls[2][0]).not.toContain("-W")
    expect(bindCalls[2][7]).toBe(300_000)
    // 4th call: free user weekly tier with the 2.5M limit on the week key
    expect(bindCalls[3][1]).toBe("user:user1")
    expect(bindCalls[3][0]).toBe(getWeekKey())
    expect(bindCalls[3][7]).toBe(2_500_000)
  })

  it("blocks premium users when the daily cap is exhausted even if weekly budget remains", async () => {
    const { DB, runMock } = mockDb()
    runMock
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // total succeeds
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // weekly user succeeds
      .mockResolvedValueOnce({ meta: { changes: 0 } }) // daily user fails
    const result = await reserveBudget({ DB }, "premium", "user1")
    expect(result.failure).toBe("user")
    expect(result.userReserved).toBe(true)
    expect(result.premiumDailyReserved).toBe(false)
  })
})

describe("settleBudget", () => {
  it("settles total tier for a premium user", async () => {
    const { DB, runMock } = mockDb()
    await settleBudget({ DB }, "premium", "user1", 50000, 10000)
    // Total settle + weekly per-user settle + daily per-user settle
    expect(runMock).toHaveBeenCalledTimes(3)
  })

  it("settles free tier for a free user", async () => {
    const { DB, runMock } = mockDb()
    await settleBudget({ DB }, "free", "user1", 50000, 10000)
    // Total settle + free settle + daily per-user settle + weekly per-user settle
    expect(runMock).toHaveBeenCalledTimes(4)
  })

  it("settles with defaults when estimated/actual not provided", async () => {
    const { DB } = mockDb()
    await settleBudget({ DB }, "premium", "user1")
    // Should not throw
    expect(true).toBe(true)
  })

  it("settles without userId", async () => {
    const { DB, runMock } = mockDb()
    await settleBudget({ DB }, "premium")
    // Only total settle
    expect(runMock).toHaveBeenCalledTimes(1)
  })

  it("does not settle the promotional total for the paid fallback", async () => {
    const { DB, runMock } = mockDb()
    await settleBudget({ DB }, "premium", "user1", 50000, 10000, { skipTotal: true })
    // Weekly + daily per-user settles only
    expect(runMock).toHaveBeenCalledTimes(2)
  })

  it("releases only tiers that were reserved", async () => {
    const { DB, runMock } = mockDb()
    await releaseBudget({ DB }, { totalReserved: false, freeReserved: false, userReserved: true, premiumDailyReserved: false, freeWeeklyReserved: false }, "premium", "user1")
    expect(runMock).toHaveBeenCalledTimes(1)
  })

  it("releases the premium daily tier when it was reserved", async () => {
    const { DB, runMock } = mockDb()
    await releaseBudget({ DB }, { totalReserved: false, freeReserved: false, userReserved: false, premiumDailyReserved: true, freeWeeklyReserved: false }, "premium", "user1")
    expect(runMock).toHaveBeenCalledTimes(1)
  })

  it("releases the free weekly tier when it was reserved", async () => {
    const { DB, runMock } = mockDb()
    await releaseBudget({ DB }, { totalReserved: false, freeReserved: false, userReserved: false, premiumDailyReserved: false, freeWeeklyReserved: true }, "free", "user1")
    expect(runMock).toHaveBeenCalledTimes(1)
  })

  it("settles free daily and weekly user tiers", async () => {
    const { DB, bindMock } = mockDb()
    await settleBudget({ DB }, "free", "user1", 50000, 10000)
    const bindCalls = bindMock.mock.calls
    // Total settle (daily key), then free, then daily user, then weekly user
    expect(bindCalls[0][4]).toBe("total")
    expect(bindCalls[2][4]).toBe("user:user1")
    expect(bindCalls[2][3]).not.toContain("-W")
    expect(bindCalls[3][4]).toBe("user:user1")
    expect(bindCalls[3][3]).toBe(getWeekKey())
  })

  it("settles premium weekly and daily user tiers", async () => {
    const { DB, bindMock } = mockDb()
    await settleBudget({ DB }, "premium", "user1", 50000, 10000)
    const bindCalls = bindMock.mock.calls
    // Total settle (daily key), then weekly user, then daily user
    expect(bindCalls[0][4]).toBe("total")
    expect(bindCalls[1][4]).toBe("user:user1")
    expect(bindCalls[1][3]).toBe(getWeekKey())
    expect(bindCalls[2][4]).toBe("user:user1")
    expect(bindCalls[2][3]).not.toContain("-W")
  })
})

describe("getBudgetRetryAfter", () => {
  it("returns seconds until next midnight for free users", () => {
    const seconds = getBudgetRetryAfter("free")
    expect(seconds).toBeGreaterThan(0)
    expect(seconds).toBeLessThanOrEqual(86400)
  })

  it("returns seconds until next Monday for free users on the weekly cap", () => {
    const seconds = getBudgetRetryAfter("free", true)
    expect(seconds).toBeGreaterThan(0)
    expect(seconds).toBeLessThanOrEqual(7 * 86400)
    const now = new Date()
    const day = now.getUTCDay()
    const expectedDays = (8 - day) % 7 || 7
    const expectedSeconds = Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + expectedDays) - now.getTime()) / 1000)
    expect(seconds).toBe(expectedSeconds)
  })

  it("returns seconds until next Monday for premium users", () => {
    const seconds = getBudgetRetryAfter("premium")
    expect(seconds).toBeGreaterThan(0)
    expect(seconds).toBeLessThanOrEqual(7 * 86400)
    const now = new Date()
    const day = now.getUTCDay()
    const expectedDays = (8 - day) % 7 || 7
    const expectedSeconds = Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + expectedDays) - now.getTime()) / 1000)
    expect(seconds).toBe(expectedSeconds)
  })
})

describe("getBudgetStatus", () => {
  it("returns default values when no budget rows exist", async () => {
    const { DB } = mockDb()
    const status = await getBudgetStatus({ DB }, "user1", "free")
    expect(status.totalUsed).toBe(0)
    expect(status.totalLimit).toBeGreaterThan(0)
    expect(status.userUsed).toBe(0)
    expect(status.userRemaining).toBeGreaterThan(0)
  })

  it("gives free users the full shared quota", async () => {
    const { DB } = mockDb()
    const status = await getBudgetStatus({ DB }, "user1", "free")
    expect(status.freeLimit).toBe(2_500_000)
    expect(status.freeRemaining).toBe(2_500_000)
  })

  it("returns correct values from existing rows", async () => {
    const { DB, allMock } = mockDb()
    const d = new Date()
    const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`
    allMock.mockResolvedValue({
      results: [
        { date, tier: "total", used_tokens: 100000 },
        { date, tier: "free", used_tokens: 50000 },
        { date, tier: "user:user1", used_tokens: 30000 },
      ],
    })
    const status = await getBudgetStatus({ DB }, "user1", "free")
    expect(status.totalUsed).toBe(100000)
    expect(status.freeUsed).toBe(50000)
    expect(status.userUsed).toBe(30000)
  })

  it("splits premium weekly and daily user usage from the same tier key", async () => {
    const { DB, allMock } = mockDb()
    const d = new Date()
    const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`
    allMock.mockResolvedValue({
      results: [
        { date, tier: "total", used_tokens: 100000 },
        { date, tier: "user:user1", used_tokens: 200000 },
        { date: getWeekKey(), tier: "user:user1", used_tokens: 800000 },
      ],
    })
    const status = await getBudgetStatus({ DB }, "user1", "premium")
    expect(status.userUsed).toBe(800000)
    expect(status.userDailyUsed).toBe(200000)
    expect(status.userDailyLimit).toBe(900_000)
    expect(status.userDailyRemaining).toBe(700_000)
    expect(status.totalUsed).toBe(100000)
  })

  it("handles missing userId gracefully", async () => {
    const { DB } = mockDb()
    const status = await getBudgetStatus({ DB }, undefined, "free")
    expect(status.userUsed).toBe(0)
    expect(status.userLimit).toBeGreaterThan(0)
  })

  it("reports weekly period and 5M limit for premium users", async () => {
    const { DB } = mockDb()
    const status = await getBudgetStatus({ DB }, "user1", "premium")
    expect(status.period).toBe("week")
    expect(status.periodKey).toBe(getWeekKey())
    expect(status.userLimit).toBe(5_000_000)
    expect(status.userDailyLimit).toBe(900_000)
  })

  it("reports daily and weekly user limits for free users", async () => {
    const { DB, allMock } = mockDb()
    const d = new Date()
    const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`
    allMock.mockResolvedValue({
      results: [
        { date, tier: "user:user1", used_tokens: 100000 },
        { date: getWeekKey(), tier: "user:user1", used_tokens: 1000000 },
      ],
    })
    const status = await getBudgetStatus({ DB }, "user1", "free")
    expect(status.userUsed).toBe(100000)
    expect(status.userLimit).toBe(300_000)
    expect(status.userWeeklyUsed).toBe(1000000)
    expect(status.userWeeklyLimit).toBe(2_500_000)
    expect(status.userWeeklyRemaining).toBe(1_500_000)
  })

  it("reports daily period for free users", async () => {
    const { DB } = mockDb()
    const status = await getBudgetStatus({ DB }, "user1", "free")
    expect(status.period).toBe("day")
    expect(status.userWeeklyLimit).toBe(2_500_000)
    expect(status.userWeeklyUsed).toBe(0)
  })
})
