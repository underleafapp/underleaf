import { describe, expect, it } from "vitest"
import { decodeWebhookPayload } from "./webhook-decoder"

describe("decodeWebhookPayload", () => {
  it("decodes verified JSON without altering provider fields", () => {
    const payload = { type: "payment.succeeded", timestamp: "1700000000", data: { subscription_id: "sub_1", provider_field: "kept" } }
    expect(decodeWebhookPayload(JSON.stringify(payload))).toEqual(payload)
  })

  it("leaves malformed JSON for the route's 400 boundary", () => {
    expect(() => decodeWebhookPayload("not-json")).toThrow(SyntaxError)
  })

  it("rejects JSON that is not a lifecycle envelope", () => {
    expect(() => decodeWebhookPayload(JSON.stringify({ type: "payment.succeeded" }))).toThrow("Invalid webhook payload")
    expect(() => decodeWebhookPayload(JSON.stringify({ type: "", data: {} }))).toThrow("Invalid webhook payload")
  })
})
