export type SubscriptionLifecycleStatus =
  | "pending"
  | "active"
  | "on_hold"
  | "past_due"
  | "failed"
  | "cancelled"
  | "expired"
  | string

export interface LifecycleCursor {
  status: SubscriptionLifecycleStatus
  eventAt: number | null
  eventId: string | null
}

const STATUS_ORDER: Record<string, number> = {
  pending: 0,
  active: 1,
  on_hold: 2,
  past_due: 3,
  failed: 4,
  cancelled: 5,
  expired: 5,
}

export function lifecycleStatusOrder(status: SubscriptionLifecycleStatus): number {
  return STATUS_ORDER[status] ?? 6
}

export function eventTimestampMillis(timestamp: string | undefined, fallback: number): number {
  if (!timestamp) return fallback
  const numeric = Number(timestamp)
  if (Number.isFinite(numeric)) return numeric < 1_000_000_000_000 ? numeric * 1000 : numeric
  const parsed = Date.parse(timestamp)
  return Number.isFinite(parsed) ? parsed : fallback
}

/**
 * Mirrors the SQL optimistic ordering policy used by subscription handlers.
 * Equal timestamps accept a repeat delivery and forward lifecycle transitions,
 * while a later state cannot be overwritten by a lower-priority stale event.
 */
export function shouldApplyLifecycleEvent(current: LifecycleCursor, incoming: LifecycleCursor): boolean {
  if (current.eventAt === null) return true
  if (incoming.eventAt === null) return true
  if (incoming.eventAt > current.eventAt) return true
  if (incoming.eventAt < current.eventAt) return false
  return current.eventId === null
    || incoming.eventId === null
    || incoming.eventId === current.eventId
    || lifecycleStatusOrder(current.status) <= lifecycleStatusOrder(incoming.status)
}

export interface SubscriptionEntitlementState {
  status: SubscriptionLifecycleStatus
  paidThrough: number | null
  currentPeriodEnd: number | null
  graceEndsAt: number | null
}

export function subscriptionAccessUntil(state: SubscriptionEntitlementState): number {
  return Math.max(state.paidThrough ?? 0, state.currentPeriodEnd ?? 0, state.graceEndsAt ?? 0)
}

export function hasSubscriptionEntitlement(state: SubscriptionEntitlementState, nowSeconds: number): boolean {
  return ["active", "on_hold", "past_due"].includes(state.status)
    && subscriptionAccessUntil(state) > nowSeconds
}

/** Entitlement is user-wide: another valid subscription keeps access active. */
export function hasAnySubscriptionEntitlement(
  states: readonly SubscriptionEntitlementState[],
  nowSeconds: number,
): boolean {
  return states.some((state) => hasSubscriptionEntitlement(state, nowSeconds))
}

export function reduceEntitlementPlan(
  states: readonly SubscriptionEntitlementState[],
  nowSeconds: number,
): "free" | "premium" {
  return hasAnySubscriptionEntitlement(states, nowSeconds) ? "premium" : "free"
}
