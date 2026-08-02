// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { reserveBudget, releaseBudget, settleBudget, getBudgetStatus } from "./budget"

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
    expect(result).toEqual({ totalReserved: true, freeReserved: false, userReserved: true, failure: undefined })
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
      .mockResolvedValueOnce({ meta: { changes: 1 } }) // per-user
    const result = await reserveBudget({ DB }, "free", "user1")
    expect(result.failure).toBeUndefined()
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
})

describe("settleBudget", () => {
  it("settles total tier for a premium user", async () => {
    const { DB, runMock } = mockDb()
    await settleBudget({ DB }, "premium", "user1", 50000, 10000)
    // Total settle + per-user settle
    expect(runMock).toHaveBeenCalledTimes(2)
  })

  it("settles free tier for a free user", async () => {
    const { DB, runMock } = mockDb()
    await settleBudget({ DB }, "free", "user1", 50000, 10000)
    // Total settle + free settle + per-user settle
    expect(runMock).toHaveBeenCalledTimes(3)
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
    expect(runMock).toHaveBeenCalledTimes(1)
  })

  it("releases only tiers that were reserved", async () => {
    const { DB, runMock } = mockDb()
    await releaseBudget({ DB }, { totalReserved: false, freeReserved: false, userReserved: true }, "premium", "user1")
    expect(runMock).toHaveBeenCalledTimes(1)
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
    allMock.mockResolvedValue({
      results: [
        { tier: "total", used_tokens: 100000 },
        { tier: "free", used_tokens: 50000 },
        { tier: "user:user1", used_tokens: 30000 },
      ],
    })
    const status = await getBudgetStatus({ DB }, "user1", "free")
    expect(status.totalUsed).toBe(100000)
    expect(status.freeUsed).toBe(50000)
    expect(status.userUsed).toBe(30000)
  })

  it("handles missing userId gracefully", async () => {
    const { DB } = mockDb()
    const status = await getBudgetStatus({ DB }, undefined, "free")
    expect(status.userUsed).toBe(0)
    expect(status.userLimit).toBeGreaterThan(0)
  })
})
