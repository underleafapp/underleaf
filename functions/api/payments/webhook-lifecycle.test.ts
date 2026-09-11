import { describe, expect, it } from "vitest"
import {
  eventTimestampMillis,
  hasAnySubscriptionEntitlement,
  hasSubscriptionEntitlement,
  lifecycleStatusOrder,
  reduceEntitlementPlan,
  shouldApplyLifecycleEvent,
  subscriptionAccessUntil,
} from "./webhook-lifecycle"

describe("webhook lifecycle ordering", () => {
  it.each([
    [{ status: "active", eventAt: 100, eventId: "a" }, { status: "cancelled", eventAt: 99, eventId: "b" }, false],
    [{ status: "cancelled", eventAt: 100, eventId: "a" }, { status: "active", eventAt: 100, eventId: "b" }, false],
    [{ status: "active", eventAt: 100, eventId: null }, { status: "cancelled", eventAt: 100, eventId: "b" }, true],
    [{ status: "cancelled", eventAt: 100, eventId: "a" }, { status: "cancelled", eventAt: 100, eventId: "a" }, true],
    [{ status: "active", eventAt: 100, eventId: "a" }, { status: "active", eventAt: 101, eventId: "b" }, true],
  ] as const)("applies only accepted event transitions", (current, incoming, expected) => {
    expect(shouldApplyLifecycleEvent(current, incoming)).toBe(expected)
  })

  it("keeps status precedence explicit", () => {
    expect(lifecycleStatusOrder("pending")).toBeLessThan(lifecycleStatusOrder("active"))
    expect(lifecycleStatusOrder("cancelled")).toBe(lifecycleStatusOrder("expired"))
    expect(lifecycleStatusOrder("provider-new-status")).toBe(6)
  })

  it("normalizes provider timestamps at the lifecycle boundary", () => {
    expect(eventTimestampMillis("1700000000", 0)).toBe(1700000000000)
    expect(eventTimestampMillis("2024-01-01T00:00:00.000Z", 0)).toBe(Date.parse("2024-01-01T00:00:00.000Z"))
    expect(eventTimestampMillis("invalid", 42)).toBe(42)
  })
})

describe("webhook entitlement reducer", () => {
  const active = { status: "active", paidThrough: 200, currentPeriodEnd: null, graceEndsAt: null } as const
  const expired = { status: "cancelled", paidThrough: 1, currentPeriodEnd: 1, graceEndsAt: null } as const

  it("uses the furthest access boundary for one subscription", () => {
    expect(subscriptionAccessUntil({ status: "on_hold", paidThrough: 100, currentPeriodEnd: 200, graceEndsAt: 300 })).toBe(300)
    expect(hasSubscriptionEntitlement(active, 100)).toBe(true)
    expect(hasSubscriptionEntitlement(expired, 100)).toBe(false)
  })

  it("keeps a user entitled when any subscription remains valid", () => {
    expect(hasAnySubscriptionEntitlement([expired, active], 100)).toBe(true)
    expect(hasAnySubscriptionEntitlement([expired], 100)).toBe(false)
    expect(reduceEntitlementPlan([expired, active], 100)).toBe("premium")
    expect(reduceEntitlementPlan([expired], 100)).toBe("free")
  })
})
