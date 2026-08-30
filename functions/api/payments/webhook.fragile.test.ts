import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestPost } from "./webhook"

vi.mock("./webhook-utils", () => ({
  verifyWebhook: vi.fn(),
  resolveUserId: vi.fn(),
  activateSubscription: vi.fn(),
  deactivateSubscription: vi.fn(),
  handleSubscriptionFailed: vi.fn(),
  handleSubscriptionOnHold: vi.fn(),
  handleSubscriptionUpdated: vi.fn(),
}))

import * as webhookUtils from "./webhook-utils"

function makeRequest(id = "wh_fragile") {
  return new Request("https://example.com/api/payments/webhook", {
    method: "POST",
    headers: {
      "webhook-id": id,
      "webhook-timestamp": "1700000000",
      "webhook-signature": "v1,sig1",
    },
    body: JSON.stringify({
      type: "subscription.active",
      data: { subscription_id: "sub_fragile" },
    }),
  })
}

function makeContext(db: D1Database, id = "wh_fragile") {
  return {
    request: makeRequest(id),
    env: { DB: db, DODO_WEBHOOK_SECRET: "secret" },
    data: {
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    },
    params: {},
    waitUntil: vi.fn(),
  } as any
}

describe("webhook idempotency recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(webhookUtils.verifyWebhook).mockResolvedValue(true)
  })

  it("releases a claimed idempotency key when processing fails so the provider can retry", async () => {
    const statements: string[] = []
    const db = {
      prepare: vi.fn((sql: string) => {
        statements.push(sql)
        if (sql.startsWith("SELECT key")) {
          return { bind: vi.fn(() => ({ first: vi.fn().mockResolvedValue({ status: "processing", updated_at: Date.now() }) })) }
        }
        if (sql.startsWith("INSERT OR IGNORE")) {
          return { bind: vi.fn(() => ({ run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }) })) }
        }
        if (sql.startsWith("UPDATE idempotency_keys SET status = 'failed'")) {
          return { bind: vi.fn(() => ({ run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }) })) }
        }
        throw new Error(`Unexpected SQL: ${sql}`)
      }),
    } as unknown as D1Database

    vi.mocked(webhookUtils.activateSubscription).mockRejectedValueOnce(new Error("transient DB failure"))

    const response = await onRequestPost(makeContext(db))

    expect(response.status).toBe(500)
    expect(statements.some((sql) => sql.startsWith("UPDATE idempotency_keys SET status = 'failed'"))).toBe(true)
  })

  it("does not process when another delivery wins the atomic idempotency claim", async () => {
    const db = {
      prepare: vi.fn((sql: string) => {
        if (sql.startsWith("SELECT status")) {
          return { bind: vi.fn(() => ({ first: vi.fn().mockResolvedValue({ status: "processing", updated_at: Date.now() }) })) }
        }
        if (sql.startsWith("INSERT OR IGNORE")) {
          return { bind: vi.fn(() => ({ run: vi.fn().mockResolvedValue({ meta: { changes: 0 } }) })) }
        }
        if (sql.startsWith("UPDATE idempotency_keys SET status = 'processing'")) {
          return { bind: vi.fn(() => ({ run: vi.fn().mockResolvedValue({ meta: { changes: 0 } }) })) }
        }
        throw new Error(`Unexpected SQL: ${sql}`)
      }),
    } as unknown as D1Database

    const response = await onRequestPost(makeContext(db))

    expect(response.status).toBe(409)
    expect(webhookUtils.activateSubscription).not.toHaveBeenCalled()
  })

  it("returns a retryable error when the idempotency store itself is unavailable", async () => {
    const db = {
      prepare: vi.fn((sql: string) => {
        if (sql.startsWith("SELECT key")) {
          return { bind: vi.fn(() => ({ first: vi.fn().mockResolvedValue(null) })) }
        }
        if (sql.startsWith("INSERT OR IGNORE")) {
          return { bind: vi.fn(() => ({ run: vi.fn().mockRejectedValue(new Error("D1 unavailable")) })) }
        }
        throw new Error(`Unexpected SQL: ${sql}`)
      }),
    } as unknown as D1Database

    vi.mocked(webhookUtils.activateSubscription).mockResolvedValue(undefined)

    const response = await onRequestPost(makeContext(db))

    expect(response.status).toBe(503)
    expect(webhookUtils.activateSubscription).not.toHaveBeenCalled()
  })
})
