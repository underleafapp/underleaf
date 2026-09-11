import { describe, expect, it, vi } from "vitest"
import { getBudgetStatus } from "../utils/budget"
import { buildDailyUsageHistory, buildSubscriptionEntitlement, readEntitlementUsage } from "./read-model"

vi.mock("../utils/budget", () => ({ getBudgetStatus: vi.fn() }))

describe("usage read model", () => {
  it("builds a stable sorted daily history and omits weekly rows", () => {
    expect(buildDailyUsageHistory([
      { date: "2024-01-02", tier: "user:u1", used_tokens: 20 },
      { date: "2024-W01", tier: "user:u1", used_tokens: 900 },
      { date: "2024-01-01", tier: "total", used_tokens: 100 },
      { date: "2024-01-01", tier: "free", used_tokens: 40 },
    ], "u1")).toEqual([
      { date: "2024-01-01", total: 100, free: 40, user: 0 },
      { date: "2024-01-02", total: 0, free: 0, user: 20 },
    ])
  })

  it("returns plan and budget through one server contract", async () => {
    vi.mocked(getBudgetStatus).mockResolvedValue({ totalUsed: 1 } as never)
    await expect(readEntitlementUsage({ DB: {} as D1Database }, "u1", "premium")).resolves.toEqual({
      plan: "premium",
      entitled: true,
      today: { totalUsed: 1 },
    })
  })

  it("normalizes provider subscription rows into entitlement state", () => {
    expect(buildSubscriptionEntitlement({ status: "on_hold", paid_through: 100, current_period_end: 200, grace_ends_at: 300 }, 250)).toEqual({
      status: "on_hold",
      accessUntil: 300,
      entitled: true,
    })
  })
})
