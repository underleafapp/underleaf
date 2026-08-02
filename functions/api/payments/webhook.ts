import { verifyWebhook, resolveUserId, activateSubscription, deactivateSubscription, handleSubscriptionFailed, handleSubscriptionOnHold, handleSubscriptionUpdated, type Env, type WebhookPayload } from "./webhook-utils"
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
      "SELECT key FROM idempotency_keys WHERE key = ?"
    ).bind(whId).first()
    if (existing) {
      return new Response(JSON.stringify({ received: true }), {
        headers: { "Content-Type": "application/json" },
      })
    }
    await env.DB.prepare(
      "INSERT OR IGNORE INTO idempotency_keys (key, created_at) VALUES (?, ?)"
    ).bind(whId, Date.now()).run().catch((err) => {
      logger.error("[webhook] idempotency insert failed", { error: err instanceof Error ? err.message : String(err) })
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
