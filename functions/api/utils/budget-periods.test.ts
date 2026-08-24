// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest"
import { getBudgetRetryAfter, getWeekKey } from "./budget"

afterEach(() => {
  vi.useRealTimers()
})

describe("getWeekKey", () => {
  it("uses the ISO week-year at the start of January", () => {
    expect(getWeekKey(new Date("2027-01-01T12:00:00Z"))).toBe("2026-W53")
  })

  it("uses the next ISO week-year at the end of December when appropriate", () => {
    expect(getWeekKey(new Date("2024-12-30T12:00:00Z"))).toBe("2025-W01")
    expect(getWeekKey(new Date("2024-12-31T23:59:59Z"))).toBe("2025-W01")
  })

  it("keeps every day in the same Monday-to-Sunday interval on one key", () => {
    const monday = getWeekKey(new Date("2026-08-24T00:00:00Z"))
    const sunday = getWeekKey(new Date("2026-08-30T23:59:59Z"))
    expect(monday).toBe("2026-W35")
    expect(sunday).toBe(monday)
  })
})

describe("getBudgetRetryAfter exact reset boundaries", () => {
  it("counts down to the next UTC midnight for a free daily budget", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-24T23:59:30Z"))
    expect(getBudgetRetryAfter("free")).toBe(30)
  })

  it("counts down to Monday 00:00 UTC for premium budgets", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-30T23:59:30Z"))
    expect(getBudgetRetryAfter("premium")).toBe(30)
  })

  it("uses the weekly reset for a free user's weekly cap", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-28T12:00:00Z"))
    expect(getBudgetRetryAfter("free", true)).toBe(60 * 60 * 60)
  })
})
