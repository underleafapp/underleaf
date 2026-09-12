import { createBillingAdapters } from "./billing-provider"
import type { Env } from "./webhook-utils"
import { WebhookDeliveryRepository } from "./webhook-delivery"
import { getLogger } from "../types/context"
import type { Logger } from "../utils/logger"

export async function handleWebhook(request: Request, env: Env, logger: Logger): Promise<Response> {

  const rawBody = await request.text()

  const whId = request.headers.get("webhook-id")
  const whTimestamp = request.headers.get("webhook-timestamp")
  const whSignature = request.headers.get("webhook-signature")

  if (!env.DODO_WEBHOOK_SECRET) {
    logger.error("DODO_WEBHOOK_SECRET not configured")
    return new Response("Webhook secret not configured", { status: 500 })
  }

  const { provider, subscriptions } = createBillingAdapters(env)
  let isValid = false
  try {
    isValid = await provider.verify(rawBody, { id: whId, timestamp: whTimestamp, signature: whSignature }, env.DODO_WEBHOOK_SECRET)
  } catch (err) {
    logger.error("Webhook verification error", { error: err })
    return new Response("Invalid signature", { status: 401 })
  }

  if (!isValid) {
    logger.error("Webhook verification failed")
    return new Response("Invalid signature", { status: 401 })
  }

  let event: ReturnType<typeof provider.decode>
  try {
    event = provider.decode(rawBody)
  } catch {
    return new Response("Invalid JSON", { status: 400 })
  }

  logger.info("Webhook event received", { type: event.type })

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
  event.deliveryId = whId ?? undefined

  try {
    await subscriptions.apply(event, logger)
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

/** Pages compatibility adapter for direct endpoint tests and local tooling. */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  return handleWebhook(context.request, context.env, getLogger(context))
}

function receivedResponse(): Response {
  return new Response(JSON.stringify({ received: true }), {
    headers: { "Content-Type": "application/json" },
  })
}
