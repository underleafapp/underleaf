import type { Logger } from "../utils/logger"
import {
  activateSubscription,
  deactivateSubscription,
  handlePaymentFailed,
  handlePaymentSucceeded,
  handleSubscriptionFailed,
  handleSubscriptionOnHold,
  handleSubscriptionUpdated,
  type Env,
  type WebhookPayload,
  verifyWebhook,
} from "./webhook-utils"
import { decodeWebhookPayload, isWebhookPayload } from "./webhook-decoder"

/** Provider-neutral event envelope. Dodo's payload never crosses this port. */
export interface BillingEvent {
  type: string
  deliveryId?: string
  readonly payload: unknown
}

export interface BillingProvider {
  verify(rawBody: string, headers: { id: string | null; timestamp: string | null; signature: string | null }, secret: string): Promise<boolean>
  decode(rawBody: string): BillingEvent
}

export interface SubscriptionService {
  apply(event: BillingEvent, logger: Logger): Promise<void>
}

/** Dodo is the only module that knows signature headers and provider payloads. */
export class DodoBillingProvider implements BillingProvider {
  verify(rawBody: string, headers: { id: string | null; timestamp: string | null; signature: string | null }, secret: string): Promise<boolean> {
    return verifyWebhook(rawBody, headers.id, headers.timestamp, headers.signature, secret)
  }

  decode(rawBody: string): BillingEvent {
    const payload = decodeWebhookPayload(rawBody)
    return { type: payload.type, payload }
  }
}

/** Subscription state is a local concern; only this adapter sees provider data. */
export class DodoSubscriptionService implements SubscriptionService {
  constructor(private readonly env: Env) {}

  async apply(event: BillingEvent, logger: Logger): Promise<void> {
    if (!isWebhookPayload(event.payload)) throw new Error("Invalid Dodo webhook payload")
    const payload: WebhookPayload = event.payload
    payload.webhook_id = event.deliveryId
    switch (payload.type) {
      case "subscription.active":
      case "subscription.renewed":
        await activateSubscription(this.env, payload, logger)
        return
      case "subscription.cancelled":
        await deactivateSubscription(this.env, payload, "cancelled", logger)
        return
      case "subscription.expired":
        await deactivateSubscription(this.env, payload, "expired", logger)
        return
      case "subscription.failed":
        await handleSubscriptionFailed(this.env, payload, logger)
        return
      case "subscription.on_hold":
        await handleSubscriptionOnHold(this.env, payload, logger)
        return
      case "subscription.updated":
      case "subscription.plan_changed":
        await handleSubscriptionUpdated(this.env, payload, logger)
        return
      case "payment.succeeded":
        await handlePaymentSucceeded(this.env, payload, logger)
        return
      case "payment.failed":
        await handlePaymentFailed(this.env, payload, logger)
        return
      default:
        logger.info("Unhandled webhook event", { type: payload.type })
    }
  }
}

export function createBillingAdapters(env: Env): { provider: DodoBillingProvider; subscriptions: DodoSubscriptionService } {
  const provider = new DodoBillingProvider()
  return { provider, subscriptions: new DodoSubscriptionService(env) }
}
