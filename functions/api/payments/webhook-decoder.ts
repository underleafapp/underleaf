import type { WebhookPayload } from "./webhook-utils"

/** Decode only. Signature verification and lifecycle mutation remain separate. */
export function decodeWebhookPayload(rawBody: string): WebhookPayload {
  return JSON.parse(rawBody) as WebhookPayload
}
