import type { Logger } from "../utils/logger"

export interface Env {
  DB: D1Database
  DODO_WEBHOOK_SECRET: string
}

export interface WebhookPayload {
  business_id: string
  type: string
  timestamp: string
  data: {
    subscription_id: string
    product_id: string
    customer: {
      customer_id: string
      email: string
      name: string
      metadata?: Record<string, string | number | boolean>
    }
    status: string
    metadata?: Record<string, string | number | boolean>
    previous_billing_date?: string
    next_billing_date?: string
    [key: string]: unknown
  }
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

  const email = event.data.customer?.email
  if (email) {
    const user = await env.DB.prepare(
      "SELECT id FROM users WHERE email = ?"
    ).bind(email).first<{ id: string }>()
    if (user) return user.id
  }

  return null
}

export async function activateSubscription(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const { data } = event
  const userId = await resolveUserId(env, event)
  if (!userId) {
    logger.error("Could not resolve user ID for subscription", { subscriptionId: data.subscription_id })
    return
  }

  const dodoSubId = data.subscription_id
  const dodoCustomerId = data.customer?.customer_id ?? ""
  const dodoCustomerIdOrNull = dodoCustomerId || null
  const now = Date.now()
  const toEpochSeconds = (dateStr: string | undefined, fallback: number) => {
    if (!dateStr) return fallback
    const ts = new Date(dateStr).getTime()
    return Number.isFinite(ts) ? Math.floor(ts / 1000) : fallback
  }
  const previousBilling = toEpochSeconds(data.previous_billing_date, Math.floor(now / 1000))
  const nextBilling = toEpochSeconds(data.next_billing_date, Math.floor(now / 1000) + 2592000)

  await env.DB.prepare(
    `INSERT INTO subscriptions (id, user_id, dodo_subscription_id, dodo_customer_id, status, plan, current_period_start, current_period_end, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', 'premium', ?, ?, ?, ?)
     ON CONFLICT(dodo_subscription_id) DO UPDATE SET
       status = 'active',
       current_period_start = ?,
       current_period_end = ?,
       updated_at = ?`
  ).bind(
    crypto.randomUUID(), userId, dodoSubId, dodoCustomerIdOrNull,
    previousBilling, nextBilling, now, now,
    previousBilling, nextBilling, now,
  ).run()

  await env.DB.prepare(
    "UPDATE users SET plan = 'premium', dodo_customer_id = COALESCE(?, dodo_customer_id), updated_at = ? WHERE id = ?"
  ).bind(dodoCustomerIdOrNull, now, userId).run()

  logger.info("Subscription activated", { userId, subscriptionId: dodoSubId })
}

export async function deactivateSubscription(env: Env, event: WebhookPayload, subStatus: string, logger: Logger): Promise<void> {
  const dodoSubId = event.data.subscription_id
  const now = Date.now()

  const sub = await env.DB.prepare(
    "SELECT user_id FROM subscriptions WHERE dodo_subscription_id = ?"
  ).bind(dodoSubId).first<{ user_id: string }>()

  if (sub) {
    await env.DB.prepare(
      "UPDATE subscriptions SET status = ?, updated_at = ? WHERE dodo_subscription_id = ?"
    ).bind(subStatus, now, dodoSubId).run()

    await env.DB.prepare(
      "UPDATE users SET plan = 'free', updated_at = ? WHERE id = ?"
    ).bind(now, sub.user_id).run()

    logger.info("Subscription deactivated", { userId: sub.user_id, subscriptionId: dodoSubId, status: subStatus })
  } else {
    const userId = await resolveUserId(env, event)
    if (userId) {
      await env.DB.prepare(
        "UPDATE users SET plan = 'free', updated_at = ? WHERE id = ?"
      ).bind(now, userId).run()

      logger.info("Subscription deactivated via email", { userId, subscriptionId: dodoSubId })
    } else {
      logger.error("Cannot resolve user for deactivation", { subscriptionId: dodoSubId })
    }
  }
}

export async function handleSubscriptionFailed(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = event.data.subscription_id
  const now = Date.now()

  const sub = await env.DB.prepare(
    "SELECT user_id FROM subscriptions WHERE dodo_subscription_id = ?"
  ).bind(dodoSubId).first<{ user_id: string }>()

  if (sub) {
    await env.DB.prepare(
      "UPDATE subscriptions SET status = 'failed', updated_at = ? WHERE dodo_subscription_id = ?"
    ).bind(now, dodoSubId).run()

    await env.DB.prepare(
      "UPDATE users SET plan = 'free', updated_at = ? WHERE id = ?"
    ).bind(now, sub.user_id).run()

    logger.info("Subscription failed (mandate creation failed)", { userId: sub.user_id, subscriptionId: dodoSubId })
  } else {
    const userId = await resolveUserId(env, event)
    if (userId) {
      await env.DB.prepare(
        "UPDATE users SET plan = 'free', updated_at = ? WHERE id = ?"
      ).bind(now, userId).run()

      logger.info("Subscription failed, user set to free", { userId, subscriptionId: dodoSubId })
    } else {
      logger.error("Cannot resolve user for subscription.failed", { subscriptionId: dodoSubId })
    }
  }
}

export async function handleSubscriptionOnHold(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = event.data.subscription_id
  const now = Date.now()

  const sub = await env.DB.prepare(
    "SELECT user_id FROM subscriptions WHERE dodo_subscription_id = ?"
  ).bind(dodoSubId).first<{ user_id: string }>()

  if (sub) {
    await env.DB.prepare(
      "UPDATE subscriptions SET status = 'past_due', updated_at = ? WHERE dodo_subscription_id = ?"
    ).bind(now, dodoSubId).run()

    logger.info("Subscription on hold — dunning applies, premium retained", { userId: sub.user_id, subscriptionId: dodoSubId })
  } else {
    logger.error("Cannot resolve subscription for subscription.on_hold", { subscriptionId: dodoSubId })
  }
}

export async function handleSubscriptionUpdated(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = event.data.subscription_id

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
      const sub = await env.DB.prepare(
        "SELECT user_id FROM subscriptions WHERE dodo_subscription_id = ?"
      ).bind(dodoSubId).first<{ user_id: string }>()
      if (sub) {
        await env.DB.prepare(
          "UPDATE subscriptions SET status = 'pending', updated_at = ? WHERE dodo_subscription_id = ?"
        ).bind(Date.now(), dodoSubId).run()
        logger.info("Subscription marked pending", { userId: sub.user_id, subscriptionId: dodoSubId })
      } else {
        logger.info("Subscription pending but no row found", { subscriptionId: dodoSubId })
      }
      break
    }
    default:
      logger.warn("Unhandled status in subscription.updated", { status: event.data.status ?? "missing", subscriptionId: dodoSubId })
  }
}
