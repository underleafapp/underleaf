// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet } from "./subscription"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
}))

import { getSessionUser } from "../utils/auth"

function chainableDb(firstResult: unknown = null) {
  const firstMock = vi.fn().mockResolvedValue(firstResult)
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: runMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    db: { prepare: prepareMock } as unknown as D1Database,
    firstMock, runMock, bindMock, prepareMock,
  }
}

describe("subscription onRequestGet", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null)
    const { db } = chainableDb()
    const ctx = {
      request: new Request("https://example.com/api/payments/subscription"),
      env: { DB: db },
      data: {},
      params: {},
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(401)
  })

  it("returns null subscription when no row exists", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "Free User", plan: "free" },
    } as any)
    const { db } = chainableDb(null)
    const ctx = {
      request: new Request("https://example.com/api/payments/subscription"),
      env: { DB: db },
      data: {},
      params: {},
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.subscription).toBeNull()
  })

  it("returns active subscription", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "Premium User", plan: "premium" },
    } as any)
    const { db } = chainableDb({
      id: "sub-1",
      user_id: "u1",
      dodo_subscription_id: "dodo_sub_1",
      dodo_customer_id: "dodo_cust_1",
      status: "active",
      plan: "premium",
      current_period_start: 1000,
      current_period_end: 2000,
      created_at: 500,
      updated_at: 1000,
    })
    const ctx = {
      request: new Request("https://example.com/api/payments/subscription"),
      env: { DB: db },
      data: {},
      params: {},
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.subscription.id).toBe("sub-1")
    expect(body.subscription.status).toBe("active")
    expect(body.subscription.plan).toBe("premium")
  })

  it("returns cancelled subscription", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "Cancelled User", plan: "free" },
    } as any)
    const { db } = chainableDb({
      id: "sub-2",
      user_id: "u1",
      dodo_subscription_id: "dodo_sub_2",
      dodo_customer_id: null,
      status: "cancelled",
      plan: "free",
      current_period_start: 1000,
      current_period_end: 1500,
      created_at: 500,
      updated_at: 1500,
    })
    const ctx = {
      request: new Request("https://example.com/api/payments/subscription"),
      env: { DB: db },
      data: {},
      params: {},
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.subscription.status).toBe("cancelled")
  })
})
