import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  DODO_WEBHOOK_SECRET: string
}

function decodeBase64(str: string): ArrayBuffer {
  const binaryStr = atob(str)
  const bytes = new Uint8Array(binaryStr.length)
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i)
  }
  return bytes.buffer
}

async function verifyWebhook(
  rawBody: string,
  webhookId: string | null,
  webhookTimestamp: string | null,
  webhookSignature: string | null,
  secret: string,
): Promise<boolean> {
  if (!webhookId || !webhookTimestamp || !webhookSignature) return false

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

interface WebhookPayload {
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

async function resolveUserId(env: Env, event: WebhookPayload): Promise<string | null> {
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

async function activateSubscription(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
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
  const previousBilling = data.previous_billing_date
    ? Math.floor(new Date(data.previous_billing_date).getTime() / 1000)
    : Math.floor(now / 1000)
  const nextBilling = data.next_billing_date
    ? Math.floor(new Date(data.next_billing_date).getTime() / 1000)
    : Math.floor(now / 1000) + 2592000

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

async function deactivateSubscription(env: Env, event: WebhookPayload, subStatus: string, logger: Logger): Promise<void> {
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

async function handleSubscriptionFailed(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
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

async function handleSubscriptionOnHold(env: Env, event: WebhookPayload, logger: Logger): Promise<void> {
  const dodoSubId = event.data.subscription_id
  const now = Date.now()

  const sub = await env.DB.prepare(
    "SELECT user_id FROM subscriptions WHERE dodo_subscription_id = ?"
  ).bind(dodoSubId).first<{ user_id: string }>()

  if (sub) {
    await env.DB.prepare(
      "UPDATE subscriptions SET status = 'past_due', updated_at = ? WHERE dodo_subscription_id = ?"
    ).bind(now, dodoSubId).run()

    logger.info("Subscription on hold — grace period, Dodo retries", { userId: sub.user_id, subscriptionId: dodoSubId })
  } else {
    logger.error("Cannot resolve subscription for subscription.on_hold", { subscriptionId: dodoSubId })
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context

  const rawBody = await request.text()

  const whId = request.headers.get("webhook-id")
  const whTimestamp = request.headers.get("webhook-timestamp")
  const whSignature = request.headers.get("webhook-signature")

  const isValid = await verifyWebhook(rawBody, whId, whTimestamp, whSignature, env.DODO_WEBHOOK_SECRET)
  if (!isValid) {
    logger.error("Webhook verification failed")
    return new Response("Invalid signature", { status: 401 })
  }

  let event: WebhookPayload
  try {
    event = JSON.parse(rawBody)
  } catch {
    return new Response("Invalid JSON", { status: 400 })
  }

  logger.info("Webhook event received", { type: event.type, subscriptionId: event.data?.subscription_id })

  if (whId) {
    const existing = await env.DB.prepare(
      "SELECT key FROM idempotency_keys WHERE key = ?"
    ).bind(whId).first()
    if (existing) {
      return new Response(JSON.stringify({ received: true }), {
        headers: { "Content-Type": "application/json" },
      })
    }
    await env.DB.prepare(
      "INSERT OR IGNORE INTO idempotency_keys (key, created_at) VALUES (?, ?)"
    ).bind(whId, Date.now()).run().catch(() => {})
  }

  try {
    switch (event.type) {
      case "subscription.active":
      case "subscription.renewed":
        await activateSubscription(env, event, logger)
        break
      case "subscription.cancelled":
      case "subscription.expired":
        await deactivateSubscription(env, event, "cancelled", logger)
        break
      case "subscription.failed":
        await handleSubscriptionFailed(env, event, logger)
        break
      case "subscription.on_hold":
        await handleSubscriptionOnHold(env, event, logger)
        break
      default:
        logger.info("Unhandled webhook event", { type: event.type })
    }
  } catch (err) {
    logger.error("Webhook processing error", { error: err instanceof Error ? err.message : String(err) })
    return new Response("Internal server error", { status: 500 })
  }

  return new Response(JSON.stringify({ received: true }), {
    headers: { "Content-Type": "application/json" },
  })
}
