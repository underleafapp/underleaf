import { verifyWebhook, activateSubscription, deactivateSubscription, handleSubscriptionFailed, handleSubscriptionOnHold, handleSubscriptionUpdated, handlePaymentSucceeded, handlePaymentFailed, type Env, type WebhookPayload } from "./webhook-utils"
import { decodeWebhookPayload } from "./webhook-decoder"
import { WebhookDeliveryRepository } from "./webhook-delivery"
import { getLogger } from "../types/context"

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = getLogger(context)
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
    event = decodeWebhookPayload(rawBody)
  } catch {
    return new Response("Invalid JSON", { status: 400 })
  }

  logger.info("Webhook event received", { type: event.type, subscriptionId: event.data?.subscription_id })

  let claimedIdempotencyKey = false
  const delivery = new WebhookDeliveryRepository(env.DB)
  if (whId) {
    const claim = await delivery.claim(whId)
    if (claim.kind === "retry") {
      logger.error("[webhook] idempotency claim failed", { error: claim.error })
      return new Response("Retry later", { status: 503 })
    }
    if (claim.kind === "processed") {
      return receivedResponse()
    }
    if (claim.kind === "in_flight") {
      return new Response("Webhook is already being processed", { status: 409 })
    }
    claimedIdempotencyKey = true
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
      await delivery.markFailed(whId).catch((releaseErr) => {
        logger.error("[webhook] idempotency release failed", { error: releaseErr })
      })
    }
    logger.error("Webhook processing error", { error: err })
    return new Response("Internal server error", { status: 500 })
  }

  if (whId && claimedIdempotencyKey) {
    try {
      const completion = await delivery.markProcessed(whId)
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
