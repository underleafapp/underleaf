import type { Logger } from "../utils/logger"
import type { ApiEnv, WebhookEnv } from "../types/environment"

export type Env = ApiEnv & WebhookEnv

export interface WebhookPayload {
  business_id?: string
  type: string
  timestamp?: string
  /** Set by the verified webhook adapter; absent in direct unit calls. */
  webhook_id?: string
  data: {
    subscription_id?: string
    product_id?: string
    customer_id?: string
    customer?: {
      customer_id?: string
      email?: string
      name?: string
      metadata?: Record<string, string | number | boolean>
    }
    status?: string
    currency?: string
    metadata?: Record<string, string | number | boolean>
    previous_billing_date?: string
    next_billing_date?: string
    recurring_pre_tax_amount?: number
    payment_id?: string
    total_amount?: number
    settlement_amount?: number
    settlement_currency?: string
    payment_method?: string
    payment_method_type?: string
    [key: string]: unknown
  }
}

const GRACE_PERIOD_SECONDS = 72 * 60 * 60

interface SubscriptionState {
  user_id: string
  paid_through: number | null
  current_period_end: number | null
  grace_ends_at: number | null
  last_event_at: number | null
  last_event_id: string | null
}

async function runBatch(db: D1Database, statements: D1PreparedStatement[]): Promise<D1Result[]> {
  if (typeof db.batch === "function") {
    return db.batch(statements)
  }
  const results: D1Result[] = []
  for (const stmt of statements) {
    results.push(await stmt.run())
  }
  return results
}

function toEpochSeconds(dateStr: string | undefined, fallback: number): number {
  if (!dateStr) return fallback
  const numeric = Number(dateStr)
  if (Number.isFinite(numeric)) {
    return numeric < 1_000_000_000_000 ? numeric : Math.floor(numeric / 1000)
  }
  const ts = new Date(dateStr).getTime()
  return Number.isFinite(ts) ? Math.floor(ts / 1000) : fallback
}

function getSubscriptionId(event: WebhookPayload): string | null {
  return event.data?.subscription_id ?? null
}

function eventTimeMillis(event: WebhookPayload, fallback: number): number {
  if (!event.timestamp) return fallback
  const numeric = Number(event.timestamp)
  if (Number.isFinite(numeric)) return numeric < 1_000_000_000_000 ? numeric * 1000 : numeric
  const parsed = Date.parse(event.timestamp)
  return Number.isFinite(parsed) ? parsed : fallback
}

async function findSubscription(env: Env, dodoSubId: string): Promise<SubscriptionState | null> {
  return env.DB.prepare(
    "SELECT user_id, paid_through, current_period_end, grace_ends_at, last_event_at, last_event_id FROM subscriptions WHERE dodo_subscription_id = ? AND deleted_at IS NULL"
  ).bind(dodoSubId).first<SubscriptionState>().catch(() => null)
}

async function setUserPlan(env: Env, userId: string, plan: "free" | "premium", now: number): Promise<void> {
  await env.DB.prepare(
    "UPDATE users SET plan = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
  ).bind(plan, now, userId).run()
}

function decodeBase64(str: string): ArrayBuffer | null {
  try {
    const binaryStr = atob(str)
    const bytes = new Uint8Array(binaryStr.length)
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i)
    }
    return bytes.buffer
  } catch {
    return null
  }
}

/**
 * Constant-time string comparison to protect against timing attacks.
 */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let result = 0
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return result === 0
}

export async function verifyWebhook(
  rawBody: string,
  webhookId: string | null,
  webhookTimestamp: string | null,
  webhookSignature: string | null,
  secret: string,
): Promise<boolean> {
  if (!webhookId || !webhookTimestamp || !webhookSignature || !secret) return false

  const ts = Number(webhookTimestamp)
  if (!Number.isFinite(ts)) return false

  const tsMillis = ts < 1_000_000_000_000 ? ts * 1000 : ts
  if (Math.abs(Date.now() - tsMillis) > 5 * 60 * 1000) return false

  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`

  const rawKey = secret.startsWith("whsec_") ? secret.slice(6) : secret
  const keyBytes = decodeBase64(rawKey)
  if (!keyBytes) return false

  try {
    const encoder = new TextEncoder()
    const key = await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    )

    const signatureBytes = await crypto.subtle.sign("HMAC", key, encoder.encode(signedContent))
    const computedSignature = btoa(String.fromCharCode(...new Uint8Array(signatureBytes)))

    const expectedSignatures = webhookSignature.split(" ").map((s) => {
      const parts = s.split(",")
      return parts.length === 2 ? parts[1] : null
    }).filter(Boolean) as string[]

    return expectedSignatures.some((sig) => constantTimeEqual(sig, computedSignature))
  } catch {
    return false
  }
}

export async function resolveUserId(env: Env, event: WebhookPayload): Promise<string | null> {
  const data = event.data ?? {}
  if (data.metadata?.user_id) {
    return String(data.metadata.user_id)
  }
  if (data.customer?.metadata?.user_id) {
    return String(data.customer.metadata.user_id)
  }

  const customerId = data.customer?.customer_id ?? (typeof data.customer_id === "string" ? data.customer_id : undefined)
  if (customerId) {
    const user = await env.DB.prepare(
      "SELECT id FROM users WHERE dodo_customer_id = ? AND deleted_at IS NULL"
    ).bind(customerId).first<{ id: string }>().catch(() => null)
    if (user) return user.id
  }

  const email = data.customer?.email
  if (email && email.trim()) {
    const user = await env.DB.prepare(
      "SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND deleted_at IS NULL"
    ).bind(email.trim()).first<{ id: string }>().catch(() => null)
    if (user) return user.id
  }

  return null
}

export async function activateSubscription(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const { data } = event
  if (!data) {
    throw new Error("Subscription event missing data payload")
  }
  const dodoSubId = getSubscriptionId(event)
  if (!dodoSubId) {
    logger.error("Subscription event missing subscription_id")
    throw new Error("Subscription event missing subscription_id")
  }
  const userId = await resolveUserId(env, event)
  if (!userId) {
    logger.error("Could not resolve user ID for subscription", { subscriptionId: dodoSubId, customerId: data.customer?.customer_id })
    return
  }

  const dodoCustomerIdOrNull = data.customer?.customer_id ?? (typeof data.customer_id === "string" ? data.customer_id : null)
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)
  const previousBilling = toEpochSeconds(data.previous_billing_date, nowSeconds)
  const nextBilling = toEpochSeconds(data.next_billing_date, nowSeconds + 2592000)

  const eventAt = eventTimeMillis(event, now)
  const eventId = event.webhook_id ?? null

  const subStatement = env.DB.prepare(
    `INSERT INTO subscriptions (id, user_id, dodo_subscription_id, dodo_customer_id, provider_product_id, currency, amount_minor, status, plan, current_period_start, current_period_end, paid_through, grace_ends_at, last_event_at, last_event_id, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 'premium', ?, ?, ?, NULL, ?, ?, ?, ?, NULL)
     ON CONFLICT(dodo_subscription_id) DO UPDATE SET
       status = 'active',
       deleted_at = NULL,
       dodo_customer_id = COALESCE(excluded.dodo_customer_id, subscriptions.dodo_customer_id),
       provider_product_id = COALESCE(excluded.provider_product_id, subscriptions.provider_product_id),
       currency = COALESCE(excluded.currency, subscriptions.currency),
       amount_minor = COALESCE(excluded.amount_minor, subscriptions.amount_minor),
       current_period_start = ?,
       current_period_end = ?,
       paid_through = ?,
       grace_ends_at = NULL,
       last_event_at = excluded.last_event_at,
       last_event_id = excluded.last_event_id,
       updated_at = ?
     WHERE excluded.last_event_at > COALESCE(subscriptions.last_event_at, -1)
       OR (excluded.last_event_at = subscriptions.last_event_at
          AND (
            subscriptions.last_event_id IS NULL
            OR excluded.last_event_id IS NULL
            OR excluded.last_event_id = subscriptions.last_event_id
            OR CASE subscriptions.status
              WHEN 'pending' THEN 0 WHEN 'active' THEN 1 WHEN 'on_hold' THEN 2
              WHEN 'past_due' THEN 3 WHEN 'failed' THEN 4
              WHEN 'cancelled' THEN 5 WHEN 'expired' THEN 5 ELSE 6
            END <= 1
          ))`
  ).bind(
    crypto.randomUUID(), userId, dodoSubId, dodoCustomerIdOrNull,
    data.product_id ?? null, data.currency ?? null, data.recurring_pre_tax_amount ?? null,
    previousBilling, nextBilling, nextBilling, eventAt, eventId, now, now,
    previousBilling, nextBilling, nextBilling, now,
  )

  // D1 executes batch statements in order. Gate the entitlement write on the
  // subscription state written by this event so an older webhook that loses
  // the optimistic event-order check cannot still re-upgrade the user.
  const userStatement = env.DB.prepare(
    `UPDATE users SET plan = 'premium', dodo_customer_id = COALESCE(?, dodo_customer_id), updated_at = ?
     WHERE id = ? AND deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM subscriptions WHERE dodo_subscription_id = ? AND user_id = ? AND status = 'active' AND last_event_at = ?)`
  ).bind(dodoCustomerIdOrNull, now, userId, dodoSubId, userId, eventAt)

  const results = await runBatch(env.DB, [subStatement, userStatement])
  const subChanges = results[0]?.meta?.changes ?? 0

  if (subChanges === 0) {
    logger.info("Ignoring stale subscription activation", { subscriptionId: dodoSubId, eventAt })
    return
  }

  logger.info("Subscription activated", { userId, subscriptionId: dodoSubId, productId: data.product_id, currency: data.currency })
}

export async function deactivateSubscription(env: Env, event: WebhookPayload, subStatus: string, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)

  if (!dodoSubId) {
    logger.error("Cannot deactivate subscription without subscription_id")
    throw new Error("Cannot deactivate subscription without subscription_id")
  }

  const sub = await findSubscription(env, dodoSubId)

  if (sub) {
    const accessUntil = Math.max(sub.paid_through ?? 0, sub.current_period_end ?? 0, sub.grace_ends_at ?? 0)
    const stillEntitled = accessUntil > nowSeconds
    const eventAt = eventTimeMillis(event, now)

    const subStatement = env.DB.prepare(
      `UPDATE subscriptions SET status = ?, grace_ends_at = ?, last_event_at = ?, last_event_id = ?, updated_at = ?
       WHERE dodo_subscription_id = ?
         AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND (
           last_event_id IS NULL OR ? IS NULL OR last_event_id = ? OR
           CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 WHEN 'on_hold' THEN 2 WHEN 'past_due' THEN 3 WHEN 'failed' THEN 4 WHEN 'cancelled' THEN 5 WHEN 'expired' THEN 5 ELSE 6 END <= ?
         )))`
    ).bind(subStatus, stillEntitled ? accessUntil : null, eventAt, event.webhook_id ?? null, now, dodoSubId, eventAt, eventAt, event.webhook_id ?? null, event.webhook_id ?? null, 5)

    const userStatement = env.DB.prepare(
      `UPDATE users SET plan = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM subscriptions WHERE dodo_subscription_id = ? AND user_id = ? AND status = ? AND last_event_at = ?)
       AND (? = 'premium' OR NOT EXISTS (
         SELECT 1 FROM subscriptions AS other WHERE other.user_id = ? AND other.deleted_at IS NULL
           AND other.dodo_subscription_id <> ? AND other.status IN ('active', 'on_hold', 'past_due')
           AND MAX(COALESCE(other.paid_through, 0), COALESCE(other.current_period_end, 0), COALESCE(other.grace_ends_at, 0)) > ?
       ))`
    ).bind(stillEntitled ? "premium" : "free", now, sub.user_id, dodoSubId, sub.user_id, subStatus, eventAt, stillEntitled ? "premium" : "free", sub.user_id, dodoSubId, nowSeconds)

    const results = await runBatch(env.DB, [subStatement, userStatement])
    if ((results[0]?.meta?.changes ?? 0) === 0) {
      logger.info("Ignoring stale subscription deactivation", { subscriptionId: dodoSubId, eventAt })
      return
    }

    logger.info("Subscription deactivated", { userId: sub.user_id, subscriptionId: dodoSubId, status: subStatus, stillEntitled })
  } else {
    const userId = await resolveUserId(env, event)
    if (userId) {
      await setUserPlan(env, userId, "free", now)
      logger.info("Subscription deactivated via user resolution", { userId, subscriptionId: dodoSubId })
    } else {
      logger.error("Cannot resolve user for deactivation", { subscriptionId: dodoSubId })
      throw new Error(`Cannot resolve user for deactivation of subscription ${dodoSubId}`)
    }
  }
}

export async function handleSubscriptionFailed(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)
  if (!dodoSubId) {
    logger.error("Cannot handle subscription.failed without subscription_id")
    throw new Error("Cannot handle subscription.failed without subscription_id")
  }

  const sub = await findSubscription(env, dodoSubId)

  if (sub) {
    const eventAt = eventTimeMillis(event, now)
    const subStatement = env.DB.prepare(
      `UPDATE subscriptions SET status = 'failed', grace_ends_at = NULL, last_event_at = ?, last_event_id = ?, updated_at = ?
       WHERE dodo_subscription_id = ?
         AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND (
           last_event_id IS NULL OR ? IS NULL OR last_event_id = ? OR
           CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 WHEN 'on_hold' THEN 2 WHEN 'past_due' THEN 3 WHEN 'failed' THEN 4 WHEN 'cancelled' THEN 5 WHEN 'expired' THEN 5 ELSE 6 END <= ?
         )))`
    ).bind(eventAt, event.webhook_id ?? null, now, dodoSubId, eventAt, eventAt, event.webhook_id ?? null, event.webhook_id ?? null, 4)

    const userStatement = env.DB.prepare(
      `UPDATE users SET plan = 'free', updated_at = ? WHERE id = ? AND deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM subscriptions WHERE dodo_subscription_id = ? AND user_id = ? AND status = 'failed' AND last_event_at = ?)
       AND NOT EXISTS (
         SELECT 1 FROM subscriptions AS other WHERE other.user_id = ? AND other.deleted_at IS NULL
           AND other.dodo_subscription_id <> ? AND other.status IN ('active', 'on_hold', 'past_due')
           AND MAX(COALESCE(other.paid_through, 0), COALESCE(other.current_period_end, 0), COALESCE(other.grace_ends_at, 0)) > ?
       )`
    ).bind(now, sub.user_id, dodoSubId, sub.user_id, eventAt, sub.user_id, dodoSubId, nowSeconds)

    const results = await runBatch(env.DB, [subStatement, userStatement])
    if ((results[0]?.meta?.changes ?? 0) === 0) {
      logger.info("Ignoring stale subscription failure", { subscriptionId: dodoSubId, eventAt })
      return
    }

    logger.info("Subscription failed (mandate creation failed)", { userId: sub.user_id, subscriptionId: dodoSubId })
  } else {
    const userId = await resolveUserId(env, event)
    if (userId) {
      await setUserPlan(env, userId, "free", now)
      logger.info("Subscription failed, user set to free", { userId, subscriptionId: dodoSubId })
    } else {
      logger.error("Cannot resolve user for subscription.failed", { subscriptionId: dodoSubId })
      throw new Error(`Cannot resolve user for subscription.failed for subscription ${dodoSubId}`)
    }
  }
}

export async function handleSubscriptionOnHold(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)
  if (!dodoSubId) {
    logger.error("Cannot handle subscription.on_hold without subscription_id")
    throw new Error("Cannot handle subscription.on_hold without subscription_id")
  }

  const sub = await findSubscription(env, dodoSubId)

  if (sub) {
    // Anchor grace period: do not extend if already on hold with a valid grace period
    const baseExpiry = Math.max(sub.paid_through ?? 0, sub.current_period_end ?? 0)
    const graceEndsAt = sub.grace_ends_at && sub.grace_ends_at > nowSeconds
      ? sub.grace_ends_at
      : (baseExpiry > nowSeconds ? baseExpiry : nowSeconds) + GRACE_PERIOD_SECONDS

    const stillEntitled = graceEndsAt > nowSeconds && (baseExpiry >= nowSeconds - GRACE_PERIOD_SECONDS)
    const eventAt = eventTimeMillis(event, now)

    const subStatement = env.DB.prepare(
      `UPDATE subscriptions SET status = 'on_hold', grace_ends_at = ?, last_event_at = ?, last_event_id = ?, updated_at = ?
       WHERE dodo_subscription_id = ?
         AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND (
           last_event_id IS NULL OR ? IS NULL OR last_event_id = ? OR
           CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 WHEN 'on_hold' THEN 2 WHEN 'past_due' THEN 3 WHEN 'failed' THEN 4 WHEN 'cancelled' THEN 5 WHEN 'expired' THEN 5 ELSE 6 END <= ?
         )))`
    ).bind(graceEndsAt, eventAt, event.webhook_id ?? null, now, dodoSubId, eventAt, eventAt, event.webhook_id ?? null, event.webhook_id ?? null, 2)

    const userStatement = env.DB.prepare(
      `UPDATE users SET plan = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM subscriptions WHERE dodo_subscription_id = ? AND user_id = ? AND status = 'on_hold' AND last_event_at = ?)
       AND (? = 'premium' OR NOT EXISTS (
         SELECT 1 FROM subscriptions AS other WHERE other.user_id = ? AND other.deleted_at IS NULL
           AND other.dodo_subscription_id <> ? AND other.status IN ('active', 'on_hold', 'past_due')
           AND MAX(COALESCE(other.paid_through, 0), COALESCE(other.current_period_end, 0), COALESCE(other.grace_ends_at, 0)) > ?
       ))`
    ).bind(stillEntitled ? "premium" : "free", now, sub.user_id, dodoSubId, sub.user_id, eventAt, stillEntitled ? "premium" : "free", sub.user_id, dodoSubId, nowSeconds)

    const results = await runBatch(env.DB, [subStatement, userStatement])
    if ((results[0]?.meta?.changes ?? 0) === 0) {
      logger.info("Ignoring stale subscription hold", { subscriptionId: dodoSubId, eventAt })
      return
    }

    logger.info("Subscription on hold — dunning applies, premium retained", { userId: sub.user_id, subscriptionId: dodoSubId, stillEntitled })
  } else {
    logger.error("Cannot resolve subscription for subscription.on_hold", { subscriptionId: dodoSubId })
  }
}

export async function handlePaymentSucceeded(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)
  const paymentId = event.data?.payment_id
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)

  if (!dodoSubId) {
    logger.info("Payment succeeded without subscription_id", { paymentId })
    return
  }

  const sub = await findSubscription(env, dodoSubId)
  if (!sub) {
    logger.warn("Payment succeeded for unknown subscription, will retry", { paymentId, subscriptionId: dodoSubId })
    throw new Error(`Payment succeeded for unknown subscription ${dodoSubId}`)
  }

  const eventAt = eventTimeMillis(event, now)
  const totalAmount = typeof event.data?.total_amount === "number" ? event.data.total_amount : null
  const currency = typeof event.data?.currency === "string" ? event.data.currency : null

  // Extend period if billing dates provided or expired
  const currentEnd = sub.current_period_end ?? nowSeconds
  const nextPeriodEnd = currentEnd > nowSeconds ? currentEnd + 2592000 : nowSeconds + 2592000

  const subStatement = env.DB.prepare(
    `UPDATE subscriptions
     SET status = 'active',
         grace_ends_at = NULL,
         current_period_end = CASE WHEN current_period_end <= ? THEN ? ELSE current_period_end END,
         paid_through = CASE WHEN paid_through IS NULL OR paid_through <= ? THEN ? ELSE paid_through END,
         amount_minor = COALESCE(?, amount_minor),
         currency = COALESCE(?, currency),
         last_event_at = ?,
         last_event_id = ?,
         updated_at = ?
     WHERE dodo_subscription_id = ?
       AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND (
         last_event_id IS NULL OR ? IS NULL OR last_event_id = ? OR
         CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 WHEN 'on_hold' THEN 2 WHEN 'past_due' THEN 3 WHEN 'failed' THEN 4 WHEN 'cancelled' THEN 5 WHEN 'expired' THEN 5 ELSE 6 END <= ?
       )))`
  ).bind(
    nowSeconds, nextPeriodEnd,
    nowSeconds, nextPeriodEnd,
    totalAmount, currency,
    eventAt, event.webhook_id ?? null, now, dodoSubId, eventAt, eventAt, event.webhook_id ?? null, event.webhook_id ?? null, 1
  )

  const userStatement = env.DB.prepare(
    `UPDATE users SET plan = 'premium', updated_at = ? WHERE id = ? AND deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM subscriptions WHERE dodo_subscription_id = ? AND user_id = ? AND status = 'active' AND last_event_at = ?)`
  ).bind(now, sub.user_id, dodoSubId, sub.user_id, eventAt)

  const results = await runBatch(env.DB, [subStatement, userStatement])
  if ((results[0]?.meta?.changes ?? 0) === 0) {
    logger.info("Ignoring stale payment success", { subscriptionId: dodoSubId, eventAt })
    return
  }

  logger.info("Subscription payment succeeded", {
    userId: sub.user_id,
    subscriptionId: dodoSubId,
    paymentId,
    currency,
  })
}

export async function handlePaymentFailed(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)
  const paymentId = event.data?.payment_id
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)

  if (!dodoSubId) {
    logger.warn("Payment failed without subscription_id", { paymentId })
    return
  }

  const sub = await findSubscription(env, dodoSubId)
  if (!sub) {
    logger.warn("Payment failed for unknown subscription, will retry", { paymentId, subscriptionId: dodoSubId })
    throw new Error(`Payment failed for unknown subscription ${dodoSubId}`)
  }

  const baseExpiry = Math.max(sub.paid_through ?? 0, sub.current_period_end ?? 0)
  // Anchor grace period: do not extend if already in grace period
  const graceEndsAt = sub.grace_ends_at && sub.grace_ends_at > nowSeconds
    ? sub.grace_ends_at
    : (baseExpiry > nowSeconds ? baseExpiry : nowSeconds) + GRACE_PERIOD_SECONDS

  // Only entitled if previous period was active/recent, never upgrade long-expired users
  const stillEntitled = graceEndsAt > nowSeconds && (baseExpiry >= nowSeconds - GRACE_PERIOD_SECONDS)
  const eventAt = eventTimeMillis(event, now)

  const subStatement = env.DB.prepare(
    `UPDATE subscriptions SET status = 'past_due', grace_ends_at = ?, last_event_at = ?, last_event_id = ?, updated_at = ?
     WHERE dodo_subscription_id = ?
       AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND (
         last_event_id IS NULL OR ? IS NULL OR last_event_id = ? OR
         CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 WHEN 'on_hold' THEN 2 WHEN 'past_due' THEN 3 WHEN 'failed' THEN 4 WHEN 'cancelled' THEN 5 WHEN 'expired' THEN 5 ELSE 6 END <= ?
       )))`
  ).bind(graceEndsAt, eventAt, event.webhook_id ?? null, now, dodoSubId, eventAt, eventAt, event.webhook_id ?? null, event.webhook_id ?? null, 3)

  const userStatement = env.DB.prepare(
    `UPDATE users SET plan = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM subscriptions WHERE dodo_subscription_id = ? AND user_id = ? AND status = 'past_due' AND last_event_at = ?)
     AND (? = 'premium' OR NOT EXISTS (
       SELECT 1 FROM subscriptions AS other WHERE other.user_id = ? AND other.deleted_at IS NULL
         AND other.dodo_subscription_id <> ? AND other.status IN ('active', 'on_hold', 'past_due')
         AND MAX(COALESCE(other.paid_through, 0), COALESCE(other.current_period_end, 0), COALESCE(other.grace_ends_at, 0)) > ?
     ))`
  ).bind(stillEntitled ? "premium" : "free", now, sub.user_id, dodoSubId, sub.user_id, eventAt, stillEntitled ? "premium" : "free", sub.user_id, dodoSubId, nowSeconds)

  const results = await runBatch(env.DB, [subStatement, userStatement])
  if ((results[0]?.meta?.changes ?? 0) === 0) {
    logger.info("Ignoring stale payment failure", { subscriptionId: dodoSubId, eventAt })
    return
  }

  logger.info("Subscription payment failed — grace period started", {
    userId: sub.user_id,
    subscriptionId: dodoSubId,
    paymentId,
    graceEndsAt,
    stillEntitled,
  })
}

export async function handleSubscriptionUpdated(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)

  const status = event.data?.status
  switch (status) {
    case "active":
      await activateSubscription(env, event, logger)
      break
    case "cancelled":
    case "expired":
      await deactivateSubscription(env, event, status, logger)
      break
    case "failed":
      await handleSubscriptionFailed(env, event, logger)
      break
    case "on_hold":
      await handleSubscriptionOnHold(env, event, logger)
      break
    case "pending": {
      if (!dodoSubId) {
        logger.warn("Subscription pending without subscription_id")
        break
      }
      const sub = await findSubscription(env, dodoSubId)
      if (sub) {
        const eventAt = eventTimeMillis(event, Date.now())
        const write = await env.DB.prepare(
          `UPDATE subscriptions SET status = 'pending', last_event_at = ?, last_event_id = ?, updated_at = ?
           WHERE dodo_subscription_id = ?
             AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND (
               last_event_id IS NULL OR ? IS NULL OR last_event_id = ? OR
               CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 WHEN 'on_hold' THEN 2 WHEN 'past_due' THEN 3 WHEN 'failed' THEN 4 WHEN 'cancelled' THEN 5 WHEN 'expired' THEN 5 ELSE 6 END <= ?
             )))`
        ).bind(eventAt, event.webhook_id ?? null, Date.now(), dodoSubId, eventAt, eventAt, event.webhook_id ?? null, event.webhook_id ?? null, 0).run()
        if ((write.meta.changes ?? 0) > 0) {
          logger.info("Subscription marked pending", { userId: sub.user_id, subscriptionId: dodoSubId })
        } else {
          logger.info("Ignoring stale pending subscription event", { subscriptionId: dodoSubId, eventAt })
        }
      } else {
        logger.info("Subscription pending but no row found", { subscriptionId: dodoSubId })
      }
      break
    }
    default:
      if (event.data?.product_id && dodoSubId) {
        const sub = await findSubscription(env, dodoSubId)
        if (sub) {
          await env.DB.prepare(
            "UPDATE subscriptions SET provider_product_id = ?, updated_at = ? WHERE dodo_subscription_id = ?"
          ).bind(event.data.product_id, Date.now(), dodoSubId).run().catch(() => null)
        }
      }
      logger.warn("Unhandled status in subscription.updated", { status: event.data?.status ?? "missing", subscriptionId: dodoSubId })
  }
}
