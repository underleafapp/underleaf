import { verifyWebhook, activateSubscription, deactivateSubscription, handleSubscriptionFailed, handleSubscriptionOnHold, handleSubscriptionUpdated, handlePaymentSucceeded, handlePaymentFailed, type Env, type WebhookPayload } from "./webhook-utils"
import type { Logger } from "../utils/logger"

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
      "SELECT key, status FROM idempotency_keys WHERE key = ?"
    ).bind(whId).first<{ key: string; status?: string }>()
    if (existing && existing.status !== "failed") {
      return new Response(JSON.stringify({ received: true }), {
        headers: { "Content-Type": "application/json" },
      })
    }
    const claim = existing
      ? env.DB.prepare("UPDATE idempotency_keys SET status = 'processing', updated_at = ? WHERE key = ?").bind(Date.now(), whId).run()
      : env.DB.prepare("INSERT OR IGNORE INTO idempotency_keys (key, created_at, status) VALUES (?, ?, 'processing')").bind(whId, Date.now()).run()
    await claim.catch((err) => {
      // Payment processing can still proceed if the auxiliary dedupe write is
      // temporarily unavailable. Dodo will retry a non-2xx response.
      logger.error("[webhook] idempotency claim failed", { error: err })
    })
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
      case "subscription.updated":
      case "subscription.plan_changed":
        await handleSubscriptionUpdated(env, event, logger)
        break
      case "payment.succeeded":
        await handlePaymentSucceeded(env, event, logger)
        break
      case "payment.failed":
        await handlePaymentFailed(env, event, logger)
        break
      default:
        logger.info("Unhandled webhook event", { type: event.type })
    }
  } catch (err) {
    if (whId) {
      await env.DB.prepare(
        "UPDATE idempotency_keys SET status = 'failed', updated_at = ? WHERE key = ?"
      ).bind(Date.now(), whId).run().catch(() => undefined)
    }
    logger.error("Webhook processing error", { error: err })
    return new Response("Internal server error", { status: 500 })
  }

  if (whId) {
    await env.DB.prepare(
      "UPDATE idempotency_keys SET status = 'processed', updated_at = ? WHERE key = ?"
    ).bind(Date.now(), whId).run().catch((err) => {
      logger.error("[webhook] idempotency completion failed", { error: err })
    })
  }

  return new Response(JSON.stringify({ received: true }), {
    headers: { "Content-Type": "application/json" },
  })
}
