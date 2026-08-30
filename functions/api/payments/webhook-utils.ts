import type { Logger } from "../utils/logger"

export interface Env {
  DB: D1Database
  DODO_WEBHOOK_SECRET: string
}

export interface WebhookPayload {
  business_id?: string
  type: string
  timestamp?: string
  /** Set by the verified webhook adapter; absent in direct unit calls. */
  webhook_id?: string
  data: {
    subscription_id?: string
    product_id?: string
    customer?: {
      customer_id: string
      email: string
      name: string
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

function toEpochSeconds(dateStr: string | undefined, fallback: number): number {
  if (!dateStr) return fallback
  const ts = new Date(dateStr).getTime()
  return Number.isFinite(ts) ? Math.floor(ts / 1000) : fallback
}

function getSubscriptionId(event: WebhookPayload): string | null {
  return event.data.subscription_id ?? null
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
  ).bind(dodoSubId).first<SubscriptionState>()
}

async function setUserPlan(env: Env, userId: string, plan: "free" | "premium", now: number): Promise<void> {
  await env.DB.prepare(
    "UPDATE users SET plan = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
  ).bind(plan, now, userId).run()
}

function decodeBase64(str: string): ArrayBuffer {
  const binaryStr = atob(str)
  const bytes = new Uint8Array(binaryStr.length)
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i)
  }
  return bytes.buffer
}

export async function verifyWebhook(
  rawBody: string,
  webhookId: string | null,
  webhookTimestamp: string | null,
  webhookSignature: string | null,
  secret: string,
): Promise<boolean> {
  if (!webhookId || !webhookTimestamp || !webhookSignature) return false

  const ts = Number(webhookTimestamp)
  if (!Number.isFinite(ts)) return false
  if (Math.abs(Date.now() - ts * 1000) > 5 * 60 * 1000) return false

  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`

  const rawKey = secret.startsWith("whsec_") ? secret.slice(6) : secret
  const encoder = new TextEncoder()
  const keyBytes = decodeBase64(rawKey)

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

  return expectedSignatures.some((sig) => sig === computedSignature)
}

export async function resolveUserId(env: Env, event: WebhookPayload): Promise<string | null> {
  if (event.data.metadata?.user_id) {
    return String(event.data.metadata.user_id)
  }

  const customerId = event.data.customer?.customer_id
  if (customerId) {
    const user = await env.DB.prepare(
      "SELECT id FROM users WHERE dodo_customer_id = ? AND deleted_at IS NULL"
    ).bind(customerId).first<{ id: string }>()
    if (user) return user.id
  }

  const email = event.data.customer?.email
  if (email) {
    const user = await env.DB.prepare(
      "SELECT id FROM users WHERE email = ? AND deleted_at IS NULL"
    ).bind(email).first<{ id: string }>()
    if (user) return user.id
  }

  return null
}

export async function activateSubscription(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const { data } = event
  const userId = await resolveUserId(env, event)
  const dodoSubId = getSubscriptionId(event)
  if (!dodoSubId) {
    logger.error("Subscription event missing subscription_id")
    return
  }
  if (!userId) {
    logger.error("Could not resolve user ID for subscription", { subscriptionId: dodoSubId })
    return
  }

  const dodoCustomerIdOrNull = data.customer?.customer_id ?? null
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)
  const previousBilling = toEpochSeconds(data.previous_billing_date, nowSeconds)
  const nextBilling = toEpochSeconds(data.next_billing_date, nowSeconds + 2592000)

  const eventAt = eventTimeMillis(event, now)
  const eventId = event.webhook_id ?? null
  const write = await env.DB.prepare(
    `INSERT INTO subscriptions (id, user_id, dodo_subscription_id, dodo_customer_id, provider_product_id, currency, amount_minor, status, plan, current_period_start, current_period_end, paid_through, grace_ends_at, last_event_at, last_event_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 'premium', ?, ?, ?, NULL, ?, ?, ?, ?)
     ON CONFLICT(dodo_subscription_id) DO UPDATE SET
       status = 'active',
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
          AND excluded.last_event_id IS NOT NULL
          AND excluded.last_event_id = subscriptions.last_event_id)`
  ).bind(
    crypto.randomUUID(), userId, dodoSubId, dodoCustomerIdOrNull,
    data.product_id ?? null, data.currency ?? null, data.recurring_pre_tax_amount ?? null,
    previousBilling, nextBilling, nextBilling, eventAt, eventId, now, now,
    previousBilling, nextBilling, nextBilling, now,
  ).run()

  if ((write.meta.changes ?? 0) === 0) {
    logger.info("Ignoring stale subscription activation", { subscriptionId: dodoSubId, eventAt })
    return
  }

  await env.DB.prepare(
    "UPDATE users SET plan = 'premium', dodo_customer_id = COALESCE(?, dodo_customer_id), updated_at = ? WHERE id = ? AND deleted_at IS NULL"
  ).bind(dodoCustomerIdOrNull, now, userId).run()

  logger.info("Subscription activated", { userId, subscriptionId: dodoSubId, productId: data.product_id, currency: data.currency })
}

export async function deactivateSubscription(env: Env, event: WebhookPayload, subStatus: string, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)

  if (!dodoSubId) {
    logger.error("Cannot deactivate subscription without subscription_id")
    return
  }

  const sub = await findSubscription(env, dodoSubId)

  if (sub) {
    const accessUntil = Math.max(sub.paid_through ?? 0, sub.current_period_end ?? 0, sub.grace_ends_at ?? 0)
    const stillEntitled = accessUntil > nowSeconds
    const eventAt = eventTimeMillis(event, now)
    const write = await env.DB.prepare(
      "UPDATE subscriptions SET status = ?, grace_ends_at = ?, last_event_at = ?, last_event_id = ?, updated_at = ? WHERE dodo_subscription_id = ? AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND last_event_id = ?))"
    ).bind(subStatus, stillEntitled ? accessUntil : null, eventAt, event.webhook_id ?? null, now, dodoSubId, eventAt, eventAt, event.webhook_id ?? null).run()
    if ((write.meta.changes ?? 0) === 0) {
      logger.info("Ignoring stale subscription deactivation", { subscriptionId: dodoSubId, eventAt })
      return
    }

    await setUserPlan(env, sub.user_id, stillEntitled ? "premium" : "free", now)

    logger.info("Subscription deactivated", { userId: sub.user_id, subscriptionId: dodoSubId, status: subStatus, stillEntitled })
  } else {
    const userId = await resolveUserId(env, event)
    if (userId) {
      await setUserPlan(env, userId, "free", now)

      logger.info("Subscription deactivated via user resolution", { userId, subscriptionId: dodoSubId })
    } else {
      logger.error("Cannot resolve user for deactivation", { subscriptionId: dodoSubId })
    }
  }
}

export async function handleSubscriptionFailed(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)
  const now = Date.now()
  if (!dodoSubId) {
    logger.error("Cannot handle subscription.failed without subscription_id")
    return
  }

  const sub = await findSubscription(env, dodoSubId)

  if (sub) {
    const eventAt = eventTimeMillis(event, now)
    const write = await env.DB.prepare(
      "UPDATE subscriptions SET status = 'failed', grace_ends_at = NULL, last_event_at = ?, last_event_id = ?, updated_at = ? WHERE dodo_subscription_id = ? AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND last_event_id = ?))"
    ).bind(eventAt, event.webhook_id ?? null, now, dodoSubId, eventAt, eventAt, event.webhook_id ?? null).run()
    if ((write.meta.changes ?? 0) === 0) {
      logger.info("Ignoring stale subscription failure", { subscriptionId: dodoSubId, eventAt })
      return
    }

    await setUserPlan(env, sub.user_id, "free", now)

    logger.info("Subscription failed (mandate creation failed)", { userId: sub.user_id, subscriptionId: dodoSubId })
  } else {
    const userId = await resolveUserId(env, event)
    if (userId) {
      await setUserPlan(env, userId, "free", now)

      logger.info("Subscription failed, user set to free", { userId, subscriptionId: dodoSubId })
    } else {
      logger.error("Cannot resolve user for subscription.failed", { subscriptionId: dodoSubId })
    }
  }
}

export async function handleSubscriptionOnHold(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)
  if (!dodoSubId) {
    logger.error("Cannot handle subscription.on_hold without subscription_id")
    return
  }

  const sub = await findSubscription(env, dodoSubId)

  if (sub) {
    const graceEndsAt = Math.max(sub.paid_through ?? 0, sub.current_period_end ?? 0, nowSeconds) + GRACE_PERIOD_SECONDS
    const eventAt = eventTimeMillis(event, now)
    const write = await env.DB.prepare(
      "UPDATE subscriptions SET status = 'on_hold', grace_ends_at = ?, last_event_at = ?, last_event_id = ?, updated_at = ? WHERE dodo_subscription_id = ? AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND last_event_id = ?))"
    ).bind(graceEndsAt, eventAt, event.webhook_id ?? null, now, dodoSubId, eventAt, eventAt, event.webhook_id ?? null).run()
    if ((write.meta.changes ?? 0) === 0) {
      logger.info("Ignoring stale subscription hold", { subscriptionId: dodoSubId, eventAt })
      return
    }

    await setUserPlan(env, sub.user_id, graceEndsAt > nowSeconds ? "premium" : "free", now)
    logger.info("Subscription on hold — dunning applies, premium retained", { userId: sub.user_id, subscriptionId: dodoSubId })
  } else {
    logger.error("Cannot resolve subscription for subscription.on_hold", { subscriptionId: dodoSubId })
  }
}

export async function handlePaymentSucceeded(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)
  const paymentId = event.data.payment_id
  const now = Date.now()

  if (!dodoSubId) {
    logger.info("Payment succeeded without subscription_id", { paymentId })
    return
  }

  const sub = await findSubscription(env, dodoSubId)
  if (!sub) {
    logger.warn("Payment succeeded for unknown subscription", { paymentId, subscriptionId: dodoSubId })
    return
  }

  const eventAt = eventTimeMillis(event, now)
  const write = await env.DB.prepare(
    "UPDATE subscriptions SET status = 'active', grace_ends_at = NULL, last_event_at = ?, last_event_id = ?, updated_at = ? WHERE dodo_subscription_id = ? AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND last_event_id = ?))"
  ).bind(eventAt, event.webhook_id ?? null, now, dodoSubId, eventAt, eventAt, event.webhook_id ?? null).run()
  if ((write.meta.changes ?? 0) === 0) {
    logger.info("Ignoring stale payment success", { subscriptionId: dodoSubId, eventAt })
    return
  }
  await setUserPlan(env, sub.user_id, "premium", now)
  logger.info("Subscription payment succeeded", {
    userId: sub.user_id,
    subscriptionId: dodoSubId,
    paymentId,
    currency: event.data.currency,
  })
}

export async function handlePaymentFailed(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)
  const paymentId = event.data.payment_id
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)

  if (!dodoSubId) {
    logger.warn("Payment failed without subscription_id", { paymentId })
    return
  }

  const sub = await findSubscription(env, dodoSubId)
  if (!sub) {
    logger.warn("Payment failed for unknown subscription", { paymentId, subscriptionId: dodoSubId })
    return
  }

  const graceEndsAt = Math.max(sub.paid_through ?? 0, sub.current_period_end ?? 0, nowSeconds) + GRACE_PERIOD_SECONDS
  const eventAt = eventTimeMillis(event, now)
  const write = await env.DB.prepare(
    "UPDATE subscriptions SET status = 'past_due', grace_ends_at = ?, last_event_at = ?, last_event_id = ?, updated_at = ? WHERE dodo_subscription_id = ? AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND last_event_id = ?))"
  ).bind(graceEndsAt, eventAt, event.webhook_id ?? null, now, dodoSubId, eventAt, eventAt, event.webhook_id ?? null).run()
  if ((write.meta.changes ?? 0) === 0) {
    logger.info("Ignoring stale payment failure", { subscriptionId: dodoSubId, eventAt })
    return
  }
  await setUserPlan(env, sub.user_id, graceEndsAt > nowSeconds ? "premium" : "free", now)
  logger.info("Subscription payment failed — grace period started", {
    userId: sub.user_id,
    subscriptionId: dodoSubId,
    paymentId,
    graceEndsAt,
  })
}

export async function handleSubscriptionUpdated(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = getSubscriptionId(event)

  switch (event.data.status) {
    case "active":
      await activateSubscription(env, event, logger)
      break
    case "cancelled":
    case "expired":
      await deactivateSubscription(env, event, event.data.status, logger)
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
          "UPDATE subscriptions SET status = 'pending', last_event_at = ?, last_event_id = ?, updated_at = ? WHERE dodo_subscription_id = ? AND (last_event_at IS NULL OR last_event_at < ? OR (last_event_at = ? AND last_event_id = ?))"
        ).bind(eventAt, event.webhook_id ?? null, Date.now(), dodoSubId, eventAt, eventAt, event.webhook_id ?? null).run()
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
      logger.warn("Unhandled status in subscription.updated", { status: event.data.status ?? "missing", subscriptionId: dodoSubId })
  }
}
