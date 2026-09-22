import { describe, it, expect, vi } from "vitest"
import { DatabaseSync } from "node:sqlite"
import { verifyWebhook, resolveUserId, activateSubscription, deactivateSubscription, handleSubscriptionFailed, handleSubscriptionOnHold, handlePaymentSucceeded, handlePaymentFailed, handleSubscriptionUpdated } from "./webhook-utils"
import type { Env, WebhookPayload } from "./webhook-utils"
import { customerId, firstStatementChanged, graceAccess, subscriptionAccessUntil, webhookClock } from "./webhook-state"

function mockEnv(overrides?: Partial<Env>): Env {
  return {
    DB: {
      prepare: vi.fn().mockReturnValue({
        bind: vi.fn().mockReturnValue({
          first: vi.fn().mockResolvedValue(null),
          run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
        }),
      }),
    },
    DODO_WEBHOOK_SECRET: "d29uZGVybGFuZA==",
    ...overrides,
  } as unknown as Env
}

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function sqliteD1(): { db: D1Database; sql: DatabaseSync } {
  const sql = new DatabaseSync(":memory:")
  sql.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, plan TEXT NOT NULL, dodo_customer_id TEXT, updated_at INTEGER, deleted_at INTEGER);
    CREATE TABLE subscriptions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, dodo_subscription_id TEXT UNIQUE NOT NULL,
      dodo_customer_id TEXT, provider_product_id TEXT, currency TEXT, amount_minor INTEGER,
      status TEXT NOT NULL, plan TEXT NOT NULL, current_period_start INTEGER, current_period_end INTEGER,
      paid_through INTEGER, grace_ends_at INTEGER, last_event_at INTEGER, last_event_id TEXT,
      created_at INTEGER, updated_at INTEGER, deleted_at INTEGER
    );
  `)

  const db = {
    prepare(query: string) {
      return {
        bind(...values: unknown[]) {
          return {
            async first<T>() { return (sql.prepare(query).get(...values) ?? null) as T | null },
            async run() {
              sql.prepare(query).run(...values)
              const changed = sql.prepare("SELECT changes() AS count").get() as { count: number }
              return { meta: { changes: changed.count } }
            },
          }
        },
      }
    },
    async batch(statements: Array<{ run: () => Promise<{ meta: { changes: number } }> }>) {
      sql.exec("BEGIN")
      try {
        const results = []
        for (const statement of statements) results.push(await statement.run())
        sql.exec("COMMIT")
        return results
      } catch (error) {
        sql.exec("ROLLBACK")
        throw error
      }
    },
  } as unknown as D1Database
  return { db, sql }
}

function makeEvent(overrides?: Partial<WebhookPayload>): WebhookPayload {
  return {
    business_id: "biz_123",
    type: "subscription.active",
    timestamp: "2024-01-01T00:00:00Z",
    data: {
      subscription_id: "sub_123",
      product_id: "prod_monthly",
      customer: {
        customer_id: "cust_123",
        email: "user@example.com",
        name: "Test User",
      },
      status: "active",
      previous_billing_date: "2024-01-01",
      next_billing_date: "2024-02-01",
    },
    ...overrides,
  }
}

describe("webhook state helpers", () => {
  const subscription = {
    user_id: "uid_1",
    paid_through: 1_100,
    current_period_end: 1_200,
    grace_ends_at: null,
    last_event_at: null,
    last_event_id: null,
  }

  it("derives one stable clock and provider identity", () => {
    const event = makeEvent({ timestamp: "1970-01-01T00:00:02.000Z", webhook_id: "delivery-1" })
    expect(webhookClock(event, 5_000)).toEqual({ now: 5_000, nowSeconds: 5, eventAt: 2_000, eventId: "delivery-1" })
    expect(customerId(event.data)).toBe("cust_123")
    expect(customerId({ customer_id: "flat" })).toBe("flat")
  })

  it("calculates access, anchored grace, and batch outcomes consistently", () => {
    expect(subscriptionAccessUntil({ ...subscription, grace_ends_at: 1_300 })).toBe(1_300)
    expect(graceAccess(subscription, 1_000)).toEqual({ baseExpiry: 1_200, graceEndsAt: 260_400, stillEntitled: true })
    expect(graceAccess({ ...subscription, paid_through: 0, current_period_end: 0 }, 300_000).stillEntitled).toBe(false)
    expect(firstStatementChanged([{ meta: { changes: 1 } } as D1Result])).toBe(true)
    expect(firstStatementChanged([{ meta: { changes: 0 } } as D1Result])).toBe(false)
  })
})

function freshTs(offsetSec = 0): string {
  return String(Math.floor(Date.now() / 1000) + offsetSec)
}

function decodeBase64(str: string): ArrayBuffer {
  const binaryStr = atob(str)
  const bytes = new Uint8Array(binaryStr.length)
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i)
  }
  return bytes.buffer
}

async function sign(secret: string, signedContent: string): Promise<string> {
  const rawKey = secret.startsWith("whsec_") ? secret.slice(6) : secret
  const key = await crypto.subtle.importKey(
    "raw",
    decodeBase64(rawKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const signatureBytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signedContent))
  return btoa(String.fromCharCode(...new Uint8Array(signatureBytes)))
}

describe("verifyWebhook", () => {
  it("returns false when headers are missing", async () => {
    expect(await verifyWebhook('{"test":true}', null, "ts", "sig", "secret")).toBe(false)
    expect(await verifyWebhook('{"test":true}', "id", null, "sig", "secret")).toBe(false)
    expect(await verifyWebhook('{"test":true}', "id", "ts", null, "secret")).toBe(false)
  })

  it("returns false when all headers are null", async () => {
    expect(await verifyWebhook("body", null, null, null, "secret")).toBe(false)
  })

  it("returns true with a valid signature and fresh timestamp", async () => {
    const body = JSON.stringify({ test: true })
    const ts = freshTs()
    const whId = "wh_123"
    const secret = "whsec_d29uZGVybGFuZA=="
    const sig = await sign(secret, `${whId}.${ts}.${body}`)
    const result = await verifyWebhook(body, whId, ts, `v1,${sig}`, secret)
    expect(result).toBe(true)
  })

  it("returns false when the timestamp is non-numeric", async () => {
    const body = JSON.stringify({ test: true })
    const whId = "wh_123"
    const secret = "whsec_d29uZGVybGFuZA=="
    const ts = freshTs()
    const sig = await sign(secret, `${whId}.${ts}.${body}`)
    const result = await verifyWebhook(body, whId, "not-a-number", `v1,${sig}`, secret)
    expect(result).toBe(false)
  })

  it("returns false when the timestamp is older than 5 minutes", async () => {
    const body = JSON.stringify({ test: true })
    const whId = "wh_123"
    const secret = "whsec_d29uZGVybGFuZA=="
    const staleTs = freshTs(-400)
    const sig = await sign(secret, `${whId}.${staleTs}.${body}`)
    const result = await verifyWebhook(body, whId, staleTs, `v1,${sig}`, secret)
    expect(result).toBe(false)
  })

  it("returns false when the timestamp is in the future beyond 5 minutes", async () => {
    const body = JSON.stringify({ test: true })
    const whId = "wh_123"
    const secret = "whsec_d29uZGVybGFuZA=="
    const futureTs = freshTs(400)
    const sig = await sign(secret, `${whId}.${futureTs}.${body}`)
    const result = await verifyWebhook(body, whId, futureTs, `v1,${sig}`, secret)
    expect(result).toBe(false)
  })

  it("strips whsec_ prefix from secret", async () => {
    const body = JSON.stringify({ test: true })
    const ts = freshTs()
    const result = await verifyWebhook(body, "wh_123", ts, "v1,sig1", "whsec_d29uZGVybGFuZA==")
    expect(result).toBe(false)
  })

  it("handles multiple expected signatures", async () => {
    const body = JSON.stringify({ test: true })
    const ts = freshTs()
    const result = await verifyWebhook(body, "wh_1", ts, "v1,wrong_sig v2,another_wrong v1,yet_another_wrong", "d29uZGVybGFuZA==")
    expect(result).toBe(false)
  })

  it("accepts a matching signature among multiple candidates", async () => {
    const body = JSON.stringify({ test: true })
    const ts = freshTs()
    const whId = "wh_123"
    const secret = "whsec_d29uZGVybGFuZA=="
    const sig = await sign(secret, `${whId}.${ts}.${body}`)
    const result = await verifyWebhook(body, whId, ts, `v1,wrong_sig v1,${sig}`, secret)
    expect(result).toBe(true)
  })
})

describe("resolveUserId", () => {
  it("resolves from metadata.user_id", async () => {
    const env = mockEnv()
    const event = makeEvent({
      data: {
        ...makeEvent().data,
        metadata: { user_id: "user_from_meta" },
        customer: { customer_id: "c", email: "e@e.com", name: "N" },
      },
    })
    expect(await resolveUserId(env, event)).toBe("user_from_meta")
  })

  it("resolves from email when no metadata.user_id", async () => {
    const env = mockEnv({
      DB: {
        prepare: vi.fn().mockReturnValue({
          bind: vi.fn().mockReturnValue({
            first: vi.fn().mockResolvedValue({ id: "user_from_email" }),
            run: vi.fn().mockResolvedValue({}),
          }),
        }),
      },
    } as unknown as Env)
    const event = makeEvent()
    expect(await resolveUserId(env, event)).toBe("user_from_email")
  })

  it("returns null when no user_id or matching email", async () => {
    const env = mockEnv()
    const event = makeEvent()
    expect(await resolveUserId(env, event)).toBeNull()
  })
})

describe("activateSubscription", () => {
  it("creates subscription and updates user to premium", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: vi.fn().mockResolvedValue(null) })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database
    const env = mockEnv({ DB: db })
    const logger = mockLogger()

    const event = makeEvent({
      data: {
        ...makeEvent().data,
        metadata: { user_id: "uid_1" },
      },
    })

    await activateSubscription(env, event, logger)

    expect(db.prepare).toHaveBeenCalledTimes(2)
    expect(runMock).toHaveBeenCalledTimes(2)
    expect(logger.info).toHaveBeenCalledWith("Subscription activated", expect.objectContaining({ userId: "uid_1" }))
  })

  it("gates the entitlement update on the subscription state written by this event", async () => {
    const batch = vi.fn().mockResolvedValue([{ meta: { changes: 1 } }, { meta: { changes: 1 } }])
    const db = {
      prepare: vi.fn((sql: string) => ({
        sql,
        bind: vi.fn(() => ({ sql, run: vi.fn(), first: vi.fn() })),
      })),
      batch,
    } as unknown as D1Database
    const env = mockEnv({ DB: db })

    await activateSubscription(env, makeEvent({
      timestamp: freshTs(),
      data: { ...makeEvent().data, metadata: { user_id: "uid_1" } },
    }), mockLogger())

    const statements = batch.mock.calls[0][0] as Array<{ sql: string }>
    expect(statements[1].sql).toContain("EXISTS (SELECT 1 FROM subscriptions")
    expect(statements[1].sql).toContain("status = 'active'")
    expect(statements[1].sql).toContain("last_event_at = ?")
  })

  it("does not let a different webhook ID at the same timestamp overwrite a lifecycle state", async () => {
    const prepared: string[] = []
    const db = {
      prepare: vi.fn((sql: string) => {
        prepared.push(sql)
        return { bind: vi.fn(() => ({ run: vi.fn(), first: vi.fn() })) }
      }),
      batch: vi.fn().mockResolvedValue([{ meta: { changes: 0 } }, { meta: { changes: 0 } }]),
    } as unknown as D1Database

    await activateSubscription(mockEnv({ DB: db }), makeEvent({
      webhook_id: "delivery-new",
      timestamp: freshTs(),
      data: { ...makeEvent().data, metadata: { user_id: "uid_1" } },
    }), mockLogger())

    const transition = prepared[0]
    expect(transition).toContain("excluded.last_event_id = subscriptions.last_event_id")
    expect(transition).not.toContain("subscriptions.status != 'active'")
  })

  it("logs error when user cannot be resolved", async () => {
    const env = mockEnv()
    const logger = mockLogger()
    const event = makeEvent()

    await activateSubscription(env, event, logger)
    expect(logger.error).toHaveBeenCalledWith("Could not resolve user ID for subscription", expect.any(Object))
  })

  it("falls back to now when billing dates are unparseable", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: vi.fn().mockResolvedValue(null) })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database
    const env = mockEnv({ DB: db })
    const logger = mockLogger()
    const before = Math.floor(Date.now() / 1000)

    await activateSubscription(env, makeEvent({
      data: {
        ...makeEvent().data,
        metadata: { user_id: "uid_1" },
        previous_billing_date: "garbage",
        next_billing_date: "also-garbage",
      },
    }), logger)

    const insertArgs = bindMock.mock.calls[0]
    const after = Math.floor(Date.now() / 1000)
    expect(Number.isFinite(insertArgs[7])).toBe(true)
    expect(Number.isFinite(insertArgs[8])).toBe(true)
    expect(insertArgs[7]).toBeGreaterThanOrEqual(before - 1)
    expect(insertArgs[7]).toBeLessThanOrEqual(after + 1)
    expect(insertArgs[8]).toBeGreaterThanOrEqual(before - 1)
    expect(insertArgs[8]).toBeLessThanOrEqual(after + 2592001)
  })
})

describe("deactivateSubscription", () => {
  it("deactivates by finding existing subscription", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const firstMock = vi.fn().mockResolvedValue({ user_id: "uid_1" })
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: firstMock })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database
    const env = mockEnv({ DB: db })
    const logger = mockLogger()
    const event = makeEvent()

    await deactivateSubscription(env, event, "cancelled", logger)

    expect(db.prepare).toHaveBeenCalled()
    expect(runMock).toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith("Subscription deactivated", expect.objectContaining({ status: "cancelled" }))
  })

  it("falls back to email when no existing subscription found", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const firstMock = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "uid_from_email" })
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: firstMock })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database
    const env = mockEnv({ DB: db })
    const logger = mockLogger()
    const event = makeEvent()

    await deactivateSubscription(env, event, "cancelled", logger)
    expect(logger.info).toHaveBeenCalledWith("Subscription deactivated via user resolution", expect.objectContaining({ userId: "uid_from_email" }))
  })
})

describe("subscription lifecycle equal-timestamp ordering", () => {
  it("keeps cancellation precedence when deliveries with the same provider timestamp arrive out of order", async () => {
    const { db, sql } = sqliteD1()
    sql.prepare("INSERT INTO users (id, plan, deleted_at) VALUES (?, ?, NULL)").run("uid_1", "free")
    const logger = mockLogger()
    const timestamp = freshTs()

    await activateSubscription(mockEnv({ DB: db }), makeEvent({
      timestamp,
      webhook_id: "delivery-active-1",
      data: { ...makeEvent().data, metadata: { user_id: "uid_1" } },
    }), logger)
    await deactivateSubscription(mockEnv({ DB: db }), makeEvent({
      timestamp,
      webhook_id: "delivery-cancelled-1",
    }), "cancelled", logger)
    await activateSubscription(mockEnv({ DB: db }), makeEvent({
      timestamp,
      webhook_id: "delivery-active-late",
      data: { ...makeEvent().data, metadata: { user_id: "uid_1" } },
    }), logger)

    expect(sql.prepare("SELECT status, last_event_id FROM subscriptions WHERE dodo_subscription_id = ?").get("sub_123"))
      .toMatchObject({ status: "cancelled", last_event_id: "delivery-cancelled-1" })
    expect(sql.prepare("SELECT plan FROM users WHERE id = ?").get("uid_1")).toMatchObject({ plan: "free" })
  })
})

describe("handleSubscriptionFailed", () => {
  it("updates subscription status to failed and user to free when sub exists", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const firstMock = vi.fn().mockResolvedValue({ user_id: "uid_1" })
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: firstMock })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database
    const env = mockEnv({ DB: db })
    const logger = mockLogger()
    const event = makeEvent()

    await handleSubscriptionFailed(env, event, logger)
    expect(logger.info).toHaveBeenCalledWith("Subscription failed (mandate creation failed)", expect.any(Object))
  })

  it("falls back to email when no subscription record exists", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const firstMock = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "uid_from_email" })
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: firstMock })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database
    const env = mockEnv({ DB: db })
    const logger = mockLogger()
    const event = makeEvent()

    await handleSubscriptionFailed(env, event, logger)
    expect(logger.info).toHaveBeenCalledWith("Subscription failed, user set to free", expect.any(Object))
  })
})

describe("handleSubscriptionOnHold", () => {
  it("updates subscription to past_due when found", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const firstMock = vi.fn().mockResolvedValue({ user_id: "uid_1" })
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: firstMock })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database
    const env = mockEnv({ DB: db })
    const logger = mockLogger()
    const event = makeEvent()

    await handleSubscriptionOnHold(env, event, logger)
    expect(logger.info).toHaveBeenCalledWith("Subscription on hold — dunning applies, premium retained", expect.any(Object))
  })

  it("logs error when subscription not found", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const firstMock = vi.fn().mockResolvedValue(null)
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: firstMock })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database
    const env = mockEnv({ DB: db })
    const logger = mockLogger()
    const event = makeEvent()

    await handleSubscriptionOnHold(env, event, logger)
    expect(logger.error).toHaveBeenCalledWith("Cannot resolve subscription for subscription.on_hold", expect.any(Object))
  })
})

describe("payment lifecycle handlers", () => {
  it("restores premium and clears the grace period after payment succeeds", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const firstMock = vi.fn().mockResolvedValue({ user_id: "uid_1", paid_through: 2000, current_period_end: 2000, grace_ends_at: 3000 })
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: firstMock })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database
    const env = mockEnv({ DB: db })
    const logger = mockLogger()

    await handlePaymentSucceeded(env, makeEvent({
      type: "payment.succeeded",
      data: { ...makeEvent().data, payment_id: "pay_1", status: "succeeded", currency: "USD" },
    }), logger)

    expect((db.prepare as ReturnType<typeof vi.fn>).mock.calls.some(([sql]) => String(sql).includes("grace_ends_at = NULL"))).toBe(true)
    expect(logger.info).toHaveBeenCalledWith("Subscription payment succeeded", expect.objectContaining({ paymentId: "pay_1" }))
  })

  it("starts a grace period after a subscription payment fails", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const firstMock = vi.fn().mockResolvedValue({ user_id: "uid_1", paid_through: 2000, current_period_end: 2000, grace_ends_at: null })
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: firstMock })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database
    const env = mockEnv({ DB: db })
    const logger = mockLogger()

    await handlePaymentFailed(env, makeEvent({
      type: "payment.failed",
      data: { ...makeEvent().data, payment_id: "pay_2", status: "failed", currency: "INR" },
    }), logger)

    expect((db.prepare as ReturnType<typeof vi.fn>).mock.calls.some(([sql]) => String(sql).includes("status = 'past_due'"))).toBe(true)
    expect(logger.info).toHaveBeenCalledWith("Subscription payment failed — grace period started", expect.objectContaining({ paymentId: "pay_2" }))
  })
})

describe("handleSubscriptionUpdated", () => {
  const subMock = (firstValue: unknown) => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const firstMock = vi.fn().mockResolvedValue(firstValue)
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: firstMock })
    return { db: { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database, runMock }
  }

  const sqls = (db: D1Database): string[] =>
    (db.prepare as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]))

  it("routes active status to activateSubscription", async () => {
    const { db } = subMock(null)
    const env = mockEnv({ DB: db })
    const logger = mockLogger()

    await handleSubscriptionUpdated(env, makeEvent({
      data: { ...makeEvent().data, status: "active", metadata: { user_id: "uid_1" } },
    }), logger)

    const sql = sqls(db)
    expect(sql.some((s) => s.startsWith("INSERT INTO subscriptions"))).toBe(true)
    expect(sql.some((s) => s.includes("UPDATE users SET plan = 'premium'"))).toBe(true)
    expect(logger.info).toHaveBeenCalledWith("Subscription activated", expect.objectContaining({ userId: "uid_1" }))
  })

  it("routes cancelled status to deactivateSubscription", async () => {
    const { db } = subMock({ user_id: "uid_1" })
    const env = mockEnv({ DB: db })
    const logger = mockLogger()

    await handleSubscriptionUpdated(env, makeEvent({ data: { ...makeEvent().data, status: "cancelled" } }), logger)

    expect(logger.info).toHaveBeenCalledWith("Subscription deactivated", expect.objectContaining({ userId: "uid_1", status: "cancelled" }))
  })

  it("routes expired status to deactivateSubscription", async () => {
    const { db } = subMock({ user_id: "uid_1" })
    const env = mockEnv({ DB: db })
    const logger = mockLogger()

    await handleSubscriptionUpdated(env, makeEvent({ data: { ...makeEvent().data, status: "expired" } }), logger)

    expect(logger.info).toHaveBeenCalledWith("Subscription deactivated", expect.objectContaining({ userId: "uid_1", status: "expired" }))
  })

  it("routes failed status to handleSubscriptionFailed", async () => {
    const { db } = subMock({ user_id: "uid_1" })
    const env = mockEnv({ DB: db })
    const logger = mockLogger()

    await handleSubscriptionUpdated(env, makeEvent({ data: { ...makeEvent().data, status: "failed" } }), logger)

    expect(logger.info).toHaveBeenCalledWith("Subscription failed (mandate creation failed)", expect.objectContaining({ userId: "uid_1" }))
  })

  it("routes on_hold status to handleSubscriptionOnHold", async () => {
    const { db } = subMock({ user_id: "uid_1" })
    const env = mockEnv({ DB: db })
    const logger = mockLogger()

    await handleSubscriptionUpdated(env, makeEvent({ data: { ...makeEvent().data, status: "on_hold" } }), logger)

    expect(logger.info).toHaveBeenCalledWith("Subscription on hold — dunning applies, premium retained", expect.objectContaining({ userId: "uid_1" }))
  })

  it("marks subscription pending without changing plan when row exists", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const firstMock = vi.fn().mockResolvedValue({ user_id: "uid_1" })
    const bindMock = vi.fn().mockReturnValue({ run: runMock, first: firstMock })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database
    const env = mockEnv({ DB: db })
    const logger = mockLogger()

    await handleSubscriptionUpdated(env, makeEvent({ data: { ...makeEvent().data, status: "pending" } }), logger)

    expect(runMock).toHaveBeenCalledTimes(1)
    expect(logger.info).toHaveBeenCalledWith("Subscription marked pending", expect.objectContaining({ userId: "uid_1" }))
  })

  it("logs info for pending when no row exists", async () => {
    const env = mockEnv()
    const logger = mockLogger()

    await handleSubscriptionUpdated(env, makeEvent({ data: { ...makeEvent().data, status: "pending" } }), logger)

    expect(logger.info).toHaveBeenCalledWith("Subscription pending but no row found", expect.any(Object))
  })

  it("warns on unknown status", async () => {
    const env = mockEnv()
    const logger = mockLogger()

    await handleSubscriptionUpdated(env, makeEvent({ data: { ...makeEvent().data, status: "weird" } }), logger)

    expect(logger.warn).toHaveBeenCalledWith("Unhandled status in subscription.updated", expect.objectContaining({ status: "weird" }))
  })

  it("warns when status is missing", async () => {
    const env = mockEnv()
    const logger = mockLogger()
    const { status: _status, ...rest } = makeEvent().data
    void _status

    await handleSubscriptionUpdated(env, makeEvent({ data: rest as WebhookPayload["data"] }), logger)

    expect(logger.warn).toHaveBeenCalledWith("Unhandled status in subscription.updated", expect.objectContaining({ status: "missing" }))
  })
})
