// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  getBudgetRetryAfter,
  getBudgetStatus,
  getWeekKey,
  releaseBudget,
  settleBudget,
  type BudgetReservation,
} from "./budget"

function mockDb() {
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const allMock = vi.fn().mockResolvedValue({ results: [] })
  const bindMock = vi.fn().mockReturnValue({ run: runMock, all: allMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    DB: { prepare: prepareMock } as unknown as D1Database,
    runMock,
    allMock,
    bindMock,
  }
}

function reservation(overrides: Partial<BudgetReservation> = {}): BudgetReservation {
  return {
    totalReserved: false,
    freeReserved: false,
    userReserved: false,
    premiumDailyReserved: false,
    freeWeeklyReserved: false,
    ...overrides,
  }
}

describe("budget calendar boundaries", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("uses the previous ISO year for New Year's days that belong to week 53", () => {
    expect(getWeekKey(new Date("2021-01-01T12:00:00Z"))).toBe("2020-W53")
    expect(getWeekKey(new Date("2021-01-03T23:59:59Z"))).toBe("2020-W53")
  })

  it("starts ISO week 1 on the first Monday of the ISO year", () => {
    expect(getWeekKey(new Date("2021-01-04T00:00:00Z"))).toBe("2021-W01")
    expect(getWeekKey(new Date("2026-01-01T00:00:00Z"))).toBe("2026-W01")
  })

  it("rolls late-December dates into the next ISO year when required", () => {
    expect(getWeekKey(new Date("2018-12-31T12:00:00Z"))).toBe("2019-W01")
  })

  it("computes daily retry from UTC midnight rather than local midnight", () => {
    vi.setSystemTime(new Date("2026-08-20T23:59:30Z"))
    expect(getBudgetRetryAfter("free")).toBe(30)
  })

  it("computes weekly retry to Monday 00:00 UTC at a Sunday boundary", () => {
    vi.setSystemTime(new Date("2026-08-23T23:59:30Z"))
    expect(getBudgetRetryAfter("premium")).toBe(30)
    expect(getBudgetRetryAfter("free", true)).toBe(30)
  })
})

describe("budget compensation invariants", () => {
  it("releases every successful free-tier reservation after a later failure", async () => {
    const { DB, bindMock, runMock } = mockDb()
    await releaseBudget(
      { DB },
      reservation({
        totalReserved: true,
        freeReserved: true,
        userReserved: true,
        freeWeeklyReserved: false,
        failure: "user-weekly",
      }),
      "free",
      "u1",
      12_345,
    )

    expect(runMock).toHaveBeenCalledTimes(3)
    expect(bindMock.mock.calls.map((call) => call[4])).toEqual([
      "total",
      "free",
      "user:u1",
    ])
    expect(bindMock.mock.calls.every((call) => call[0] === 12_345 && call[1] === 0)).toBe(true)
  })

  it("releases both premium weekly and daily user reservations independently", async () => {
    const { DB, bindMock, runMock } = mockDb()
    await releaseBudget(
      { DB },
      reservation({ userReserved: true, premiumDailyReserved: true }),
      "premium",
      "u1",
      50_000,
    )

    expect(runMock).toHaveBeenCalledTimes(2)
    expect(bindMock.mock.calls[0][3]).toMatch(/-W\d{2}$/)
    expect(bindMock.mock.calls[1][3]).not.toContain("-W")
    expect(bindMock.mock.calls.map((call) => call[4])).toEqual(["user:u1", "user:u1"])
  })

  it("does not release a weekly free reservation when the caller is settling premium", async () => {
    const { DB, runMock } = mockDb()
    await releaseBudget(
      { DB },
      reservation({ freeWeeklyReserved: true }),
      "premium",
      "u1",
    )
    expect(runMock).not.toHaveBeenCalled()
  })

  it("settles an unknown plan against the conservative free per-user period", async () => {
    const { DB, bindMock, runMock } = mockDb()
    await settleBudget({ DB }, "unexpected-plan", "u1", 50_000, 10_000)

    expect(runMock).toHaveBeenCalledTimes(2)
    expect(bindMock.mock.calls[0][4]).toBe("total")
    expect(bindMock.mock.calls[1][4]).toBe("user:u1")
    expect(bindMock.mock.calls[1][3]).not.toContain("-W")
  })
})

describe("budget status separation", () => {
  it("keeps premium daily and weekly usage separate across an ISO-year boundary", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2021-01-01T12:00:00Z"))
    try {
      const { DB, allMock } = mockDb()
      allMock.mockResolvedValue({
        results: [
          { date: "2021-01-01", tier: "total", used_tokens: 100_000 },
          { date: "2021-01-01", tier: "user:u1", used_tokens: 200_000 },
          { date: "2020-W53", tier: "user:u1", used_tokens: 800_000 },
        ],
      })

      const status = await getBudgetStatus({ DB }, "u1", "premium")
      expect(status.periodKey).toBe("2020-W53")
      expect(status.userUsed).toBe(800_000)
      expect(status.userDailyUsed).toBe(200_000)
      expect(status.totalUsed).toBe(100_000)
    } finally {
      vi.useRealTimers()
    }
  })

  it("clamps remaining values at zero for stale over-limit rows", async () => {
    const { DB, allMock } = mockDb()
    const now = new Date()
    const date = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(now.getUTCDate()).padStart(2, "0")}`
    allMock.mockResolvedValue({
      results: [
        { date, tier: "total", used_tokens: 99_000_000 },
        { date, tier: "free", used_tokens: 99_000_000 },
        { date, tier: "user:u1", used_tokens: 99_000_000 },
      ],
    })

    const status = await getBudgetStatus({ DB }, "u1", "free")
    expect(status.totalRemaining).toBe(0)
    expect(status.freeRemaining).toBe(0)
    expect(status.userRemaining).toBe(0)
  })
})
