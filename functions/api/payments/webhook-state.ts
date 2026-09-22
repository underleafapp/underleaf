import { eventTimestampMillis } from "./webhook-lifecycle"
import type { SubscriptionState } from "./webhook-repository"
import type { WebhookPayload } from "./webhook-types"

export const BILLING_PERIOD_SECONDS = 30 * 24 * 60 * 60
export const GRACE_PERIOD_SECONDS = 72 * 60 * 60

export interface WebhookClock {
  now: number
  nowSeconds: number
  eventAt: number
  eventId: string | null
}

export interface GraceAccess {
  baseExpiry: number
  graceEndsAt: number
  stillEntitled: boolean
}

export function webhookClock(event: WebhookPayload, now = Date.now()): WebhookClock {
  return {
    now,
    nowSeconds: Math.floor(now / 1000),
    eventAt: eventTimestampMillis(event.timestamp, now),
    eventId: event.webhook_id ?? null,
  }
}

export function subscriptionAccessUntil(subscription: SubscriptionState): number {
  return Math.max(
    subscription.paid_through ?? 0,
    subscription.current_period_end ?? 0,
    subscription.grace_ends_at ?? 0,
  )
}

export function graceAccess(subscription: SubscriptionState, nowSeconds: number): GraceAccess {
  const baseExpiry = Math.max(subscription.paid_through ?? 0, subscription.current_period_end ?? 0)
  const graceEndsAt = subscription.grace_ends_at && subscription.grace_ends_at > nowSeconds
    ? subscription.grace_ends_at
    : Math.max(baseExpiry, nowSeconds) + GRACE_PERIOD_SECONDS
  return {
    baseExpiry,
    graceEndsAt,
    stillEntitled: graceEndsAt > nowSeconds && baseExpiry >= nowSeconds - GRACE_PERIOD_SECONDS,
  }
}

export function firstStatementChanged(results: readonly D1Result[]): boolean {
  return (results[0]?.meta?.changes ?? 0) > 0
}

export function customerId(data: WebhookPayload["data"]): string | null {
  return data.customer?.customer_id ?? (typeof data.customer_id === "string" ? data.customer_id : null)
}
