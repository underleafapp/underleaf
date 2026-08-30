import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost } from "./webhook"
import type { Env } from "./webhook-utils"

vi.mock("./webhook-utils", () => ({
  verifyWebhook: vi.fn(),
  resolveUserId: vi.fn(),
  activateSubscription: vi.fn(),
  deactivateSubscription: vi.fn(),
  handleSubscriptionFailed: vi.fn(),
  handleSubscriptionOnHold: vi.fn(),
  handleSubscriptionUpdated: vi.fn(),
  handlePaymentSucceeded: vi.fn(),
  handlePaymentFailed: vi.fn(),
}))

import * as webhookUtils from "./webhook-utils"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  const env = {
    DB: {} as D1Database,
    DODO_WEBHOOK_SECRET: "d29uZGVybGFuZA==",
  }
  return {
    request: new Request("https://example.com/api/payments/webhook", {
      method: "POST",
      headers: {
        "webhook-id": "wh_123",
        "webhook-timestamp": "1700000000",
        "webhook-signature": "v1,sig1",
      },
      body: JSON.stringify({ type: "subscription.active", data: { subscription_id: "sub_123" } }),
    }),
    env,
    data: { logger },
    params: {} as Record<string, string>,
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("onRequestPost", () => {
  beforeEach(() => {
    vi.mocked(webhookUtils.verifyWebhook).mockReset()
    vi.mocked(webhookUtils.activateSubscription).mockReset()
    vi.mocked(webhookUtils.deactivateSubscription).mockReset()
    vi.mocked(webhookUtils.handleSubscriptionFailed).mockReset()
    vi.mocked(webhookUtils.handleSubscriptionOnHold).mockReset()
    vi.mocked(webhookUtils.handleSubscriptionUpdated).mockReset()
    vi.mocked(webhookUtils.handlePaymentSucceeded).mockReset()
    vi.mocked(webhookUtils.handlePaymentFailed).mockReset()
  })

  it("returns 401 when signature verification fails", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(false)
    const context = makeContext()
    const response = await onRequestPost(context)
    expect(response.status).toBe(401)
    const text = await response.text()
    expect(text).toBe("Invalid signature")
  })

  it("returns 400 when JSON is malformed", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    const context = makeContext({
      request: new Request("https://example.com/api/payments/webhook", {
        method: "POST",
        headers: {
          "webhook-id": "wh_123",
          "webhook-timestamp": "1700000000",
          "webhook-signature": "v1,sig1",
        },
        body: "not-json",
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(400)
  })

  it("returns 200 with received:true when idempotency key exists", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    const context = makeContext()
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue({ status: "processed", updated_at: Date.now() }),
        run: vi.fn().mockResolvedValue({ meta: { changes: 0 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toEqual({ received: true })
  })

  it("activates subscription on subscription.active event", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.activateSubscription).mockResolvedValue(undefined)
    const context = makeContext()
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.activateSubscription).toHaveBeenCalled()
  })

  it("activates subscription on subscription.renewed event", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.activateSubscription).mockResolvedValue(undefined)
    const body = JSON.stringify({ type: "subscription.renewed", data: { subscription_id: "sub_123" } })
    const request = new Request("https://example.com/api/payments/webhook", {
      method: "POST",
      headers: {
        "webhook-id": "wh_124",
        "webhook-timestamp": "1700000000",
        "webhook-signature": "v1,sig1",
      },
      body,
    })
    const context = makeContext({ request })
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.activateSubscription).toHaveBeenCalled()
  })

  it("deactivates subscription on subscription.cancelled event", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.deactivateSubscription).mockResolvedValue(undefined)
    const body = JSON.stringify({ type: "subscription.cancelled", data: { subscription_id: "sub_123" } })
    const request = new Request("https://example.com", {
      method: "POST",
      headers: { "webhook-id": "wh_125", "webhook-timestamp": "1700000000", "webhook-signature": "v1,sig1" },
      body,
    })
    const context = makeContext({ request })
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.deactivateSubscription).toHaveBeenCalledWith(expect.anything(), expect.anything(), "cancelled", expect.anything())
  })

  it("deactivates subscription on subscription.expired event", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.deactivateSubscription).mockResolvedValue(undefined)
    const body = JSON.stringify({ type: "subscription.expired", data: { subscription_id: "sub_123" } })
    const request = new Request("https://example.com", {
      method: "POST",
      headers: { "webhook-id": "wh_126", "webhook-timestamp": "1700000000", "webhook-signature": "v1,sig1" },
      body,
    })
    const context = makeContext({ request })
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.deactivateSubscription).toHaveBeenCalled()
  })

  it("handles subscription.failed event", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.handleSubscriptionFailed).mockResolvedValue(undefined)
    const body = JSON.stringify({ type: "subscription.failed", data: { subscription_id: "sub_123" } })
    const request = new Request("https://example.com", {
      method: "POST",
      headers: { "webhook-id": "wh_127", "webhook-timestamp": "1700000000", "webhook-signature": "v1,sig1" },
      body,
    })
    const context = makeContext({ request })
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.handleSubscriptionFailed).toHaveBeenCalled()
  })

  it("handles subscription.on_hold event", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.handleSubscriptionOnHold).mockResolvedValue(undefined)
    const body = JSON.stringify({ type: "subscription.on_hold", data: { subscription_id: "sub_123" } })
    const request = new Request("https://example.com", {
      method: "POST",
      headers: { "webhook-id": "wh_128", "webhook-timestamp": "1700000000", "webhook-signature": "v1,sig1" },
      body,
    })
    const context = makeContext({ request })
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.handleSubscriptionOnHold).toHaveBeenCalled()
  })

  it("routes subscription.updated event to handleSubscriptionUpdated", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.handleSubscriptionUpdated).mockResolvedValue(undefined)
    const body = JSON.stringify({ type: "subscription.updated", data: { subscription_id: "sub_123", status: "active" } })
    const request = new Request("https://example.com", {
      method: "POST",
      headers: { "webhook-id": "wh_130", "webhook-timestamp": "1700000000", "webhook-signature": "v1,sig1" },
      body,
    })
    const context = makeContext({ request })
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.handleSubscriptionUpdated).toHaveBeenCalled()
  })

  it("routes subscription.plan_changed event to handleSubscriptionUpdated", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.handleSubscriptionUpdated).mockResolvedValue(undefined)
    const body = JSON.stringify({ type: "subscription.plan_changed", data: { subscription_id: "sub_123", status: "active" } })
    const request = new Request("https://example.com", {
      method: "POST",
      headers: { "webhook-id": "wh_131", "webhook-timestamp": "1700000000", "webhook-signature": "v1,sig1" },
      body,
    })
    const context = makeContext({ request })
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.handleSubscriptionUpdated).toHaveBeenCalled()
  })

  it("handles payment.succeeded using the payment webhook handler", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.handlePaymentSucceeded).mockResolvedValue(undefined)
    const body = JSON.stringify({
      type: "payment.succeeded",
      data: { payment_id: "pay_123", subscription_id: "sub_123", status: "succeeded", currency: "USD" },
    })
    const context = makeContext({
      request: new Request("https://example.com", {
        method: "POST",
        headers: { "webhook-id": "wh_payment_ok", "webhook-timestamp": "1700000000", "webhook-signature": "v1,sig1" },
        body,
      }),
    })
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })

    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.handlePaymentSucceeded).toHaveBeenCalled()
  })

  it("handles payment.failed using the payment webhook handler", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.handlePaymentFailed).mockResolvedValue(undefined)
    const body = JSON.stringify({
      type: "payment.failed",
      data: { payment_id: "pay_456", subscription_id: "sub_123", status: "failed", currency: "INR" },
    })
    const context = makeContext({
      request: new Request("https://example.com", {
        method: "POST",
        headers: { "webhook-id": "wh_payment_failed", "webhook-timestamp": "1700000000", "webhook-signature": "v1,sig1" },
        body,
      }),
    })
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })

    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.handlePaymentFailed).toHaveBeenCalled()
  })

  it("handles unknown event types without error", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    const body = JSON.stringify({ type: "unknown.event", data: { subscription_id: "sub_123" } })
    const request = new Request("https://example.com", {
      method: "POST",
      headers: { "webhook-id": "wh_129", "webhook-timestamp": "1700000000", "webhook-signature": "v1,sig1" },
      body,
    })
    const context = makeContext({ request })
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.activateSubscription).not.toHaveBeenCalled()
    expect(webhookUtils.deactivateSubscription).not.toHaveBeenCalled()
    expect(webhookUtils.handleSubscriptionFailed).not.toHaveBeenCalled()
    expect(webhookUtils.handleSubscriptionOnHold).not.toHaveBeenCalled()
    expect(webhookUtils.handleSubscriptionUpdated).not.toHaveBeenCalled()
  })

  it("returns 500 when subscription handler throws", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.activateSubscription).mockRejectedValue(new Error("DB error"))
    const context = makeContext()
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(500)
  })

  it("handles missing webhook-id by skipping idempotency check", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.activateSubscription).mockResolvedValue(undefined)
    const request = new Request("https://example.com", {
      method: "POST",
      headers: {
        "webhook-timestamp": "1700000000",
        "webhook-signature": "v1,sig1",
      },
      body: JSON.stringify({ type: "subscription.active", data: { subscription_id: "sub_123" } }),
    })
    const context = makeContext({ request })
    const env = context.env as any
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
      }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(200)
    expect(webhookUtils.activateSubscription).toHaveBeenCalled()
  })

  it("returns a retryable error when the idempotency store is unavailable", async () => {
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
    vi.mocked(webhookUtils.activateSubscription).mockResolvedValue(undefined)
    const context = makeContext()
    const env = context.env as any
    const firstMock = vi.fn().mockResolvedValue(null)
    const runMock = vi.fn().mockRejectedValue(new Error("DB error"))
    env.DB.prepare = vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({ first: firstMock, run: runMock }),
    })
    const response = await onRequestPost(context)
    expect(response.status).toBe(503)
    expect(webhookUtils.activateSubscription).not.toHaveBeenCalled()
  })
})
