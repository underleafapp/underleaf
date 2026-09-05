import { verifyWebhook, activateSubscription, deactivateSubscription, handleSubscriptionFailed, handleSubscriptionOnHold, handleSubscriptionUpdated, handlePaymentSucceeded, handlePaymentFailed, type Env, type WebhookPayload } from "./webhook-utils"
import type { Logger } from "../utils/logger"

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context

  const rawBody = await request.text()

  const whId = request.headers.get("webhook-id")
  const whTimestamp = request.headers.get("webhook-timestamp")
  const whSignature = request.headers.get("webhook-signature")

  if (!env.DODO_WEBHOOK_SECRET) {
    logger.error("DODO_WEBHOOK_SECRET not configured")
    return new Response("Webhook secret not configured", { status: 500 })
  }

  let isValid = false
  try {
    isValid = await verifyWebhook(rawBody, whId, whTimestamp, whSignature, env.DODO_WEBHOOK_SECRET)
  } catch (err) {
    logger.error("Webhook verification error", { error: err })
    return new Response("Invalid signature", { status: 401 })
  }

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

  let claimedIdempotencyKey = false
  if (whId) {
    const now = Date.now()
    try {
      const result = await env.DB.prepare(
        "INSERT OR IGNORE INTO idempotency_keys (key, created_at, status, updated_at) VALUES (?, ?, 'processing', ?)"
      ).bind(whId, now, now).run()
      claimedIdempotencyKey = (result.meta.changes ?? 0) > 0
      if (!claimedIdempotencyKey) {
        const existing = await env.DB.prepare(
          "SELECT status, updated_at FROM idempotency_keys WHERE key = ?"
        ).bind(whId).first<{ status: string; updated_at: number | null }>()
        if (!existing) {
          logger.error("[webhook] idempotency claim disappeared")
          return new Response("Retry later", { status: 503 })
        }
        if (existing.status === "processed") {
          return receivedResponse()
        }

        // A crashed worker can leave a processing claim behind. Allow a
        // bounded takeover so the provider's retry can finish the event.
        const staleBefore = now - 10 * 60 * 1000
        const takeover = await env.DB.prepare(
          "UPDATE idempotency_keys SET status = 'processing', updated_at = ? WHERE key = ? AND status IN ('failed', 'processing') AND (status = 'failed' OR updated_at IS NULL OR updated_at < ?)"
        ).bind(now, whId, staleBefore).run()
        if ((takeover.meta.changes ?? 0) === 0) {
          // A concurrent delivery is still processing. A non-2xx response
          // makes the provider retry instead of acknowledging a lost event.
          return new Response("Webhook is already being processed", { status: 409 })
        }
        claimedIdempotencyKey = true
      }
    } catch (err) {
      logger.error("[webhook] idempotency insert failed", { error: err })
      // Do not process without a durable claim: otherwise a retry can apply
      // the same entitlement transition twice or race another delivery.
      return new Response("Retry later", { status: 503 })
    }
  }

  // Pass the verified delivery ID to lifecycle handlers so they can persist
  // provider ordering alongside the subscription state.
  event.webhook_id = whId ?? undefined

  try {
    switch (event.type) {
      case "subscription.active":
      case "subscription.renewed":
        await activateSubscription(env, event, logger)
        break
      case "subscription.cancelled":
        await deactivateSubscription(env, event, "cancelled", logger)
        break
      case "subscription.expired":
        await deactivateSubscription(env, event, "expired", logger)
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
    if (whId && claimedIdempotencyKey) {
      await env.DB.prepare(
        "UPDATE idempotency_keys SET status = 'failed', updated_at = ? WHERE key = ? AND status = 'processing'"
      ).bind(Date.now(), whId).run().catch((releaseErr) => {
        logger.error("[webhook] idempotency release failed", { error: releaseErr })
      })
    }
    logger.error("Webhook processing error", { error: err })
    return new Response("Internal server error", { status: 500 })
  }

  if (whId && claimedIdempotencyKey) {
    try {
      const completion = await env.DB.prepare(
        "UPDATE idempotency_keys SET status = 'processed', updated_at = ? WHERE key = ? AND status = 'processing'"
      ).bind(Date.now(), whId).run()
      if ((completion.meta.changes ?? 0) === 0) {
        logger.warn("[webhook] idempotency completion updated 0 rows (concurrent worker processed)")
      }
    } catch (err) {
      logger.error("[webhook] idempotency completion failed", { error: err })
      return new Response("Retry later", { status: 503 })
    }
  }

  return receivedResponse()
}

function receivedResponse(): Response {
  return new Response(JSON.stringify({ received: true }), {
    headers: { "Content-Type": "application/json" },
  })
}
