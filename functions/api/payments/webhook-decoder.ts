import type { WebhookPayload } from "./webhook-utils"
import { z } from "zod"

const metadataSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))

/** Provider fields are intentionally preserved, but the lifecycle fields are validated. */
export const webhookPayloadSchema = z.object({
  business_id: z.string().optional(),
  type: z.string().min(1),
  timestamp: z.string().optional(),
  webhook_id: z.string().optional(),
  data: z.object({
    subscription_id: z.string().optional(),
    product_id: z.string().optional(),
    customer_id: z.string().optional(),
    customer: z.object({
      customer_id: z.string().optional(),
      email: z.string().optional(),
      name: z.string().optional(),
      metadata: metadataSchema.optional(),
    }).passthrough().optional(),
    status: z.string().optional(),
    currency: z.string().optional(),
    metadata: metadataSchema.optional(),
    previous_billing_date: z.string().optional(),
    next_billing_date: z.string().optional(),
    recurring_pre_tax_amount: z.number().optional(),
    payment_id: z.string().optional(),
    total_amount: z.number().optional(),
    settlement_amount: z.number().optional(),
    settlement_currency: z.string().optional(),
    payment_method: z.string().optional(),
    payment_method_type: z.string().optional(),
  }).passthrough(),
}).passthrough()

export function isWebhookPayload(value: unknown): value is WebhookPayload {
  return webhookPayloadSchema.safeParse(value).success
}

/** Decode only. Signature verification and lifecycle mutation remain separate. */
export function decodeWebhookPayload(rawBody: string): WebhookPayload {
  const value: unknown = JSON.parse(rawBody)
  const parsed = webhookPayloadSchema.safeParse(value)
  if (!parsed.success) throw new Error("Invalid webhook payload")
  return parsed.data
}
