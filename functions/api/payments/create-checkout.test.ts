import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost } from "./create-checkout"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

import { getSessionUser } from "../utils/auth"

const mockFetch = vi.fn()
globalThis.fetch = mockFetch

function mockContext(overrides?: Record<string, unknown>) {
  const first = vi.fn().mockResolvedValue(null)
  const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const bind = vi.fn().mockReturnValue({ first, run })
  const prepare = vi.fn().mockReturnValue({ bind })
  const db = { prepare }

  return {
    request: new Request("https://underleaf.xyz/api/payments/create-checkout", {
      method: "POST",
      body: JSON.stringify({ plan: "monthly" }),
    }),
    env: {
      DB: db as unknown as D1Database,
      DODO_API_KEY: "dodo_key_123",
      DODO_USD_MONTHLY_PRODUCT_ID: "prod_monthly_usd_123",
    },
    data: {
      logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
    },
    ...overrides,
  } as any
}

describe("create-checkout onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null)
    const ctx = mockContext()
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toBe("Not authenticated")
  })

  it("returns 400 for invalid plan", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A" },
      session: { id: "s1" },
    })
    const ctx = mockContext({
      request: new Request("https://underleaf.xyz/api/payments/create-checkout", {
        method: "POST",
        body: JSON.stringify({ plan: "yearly" }),
      }),
    })
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toContain("Invalid plan")
  })

  it("returns 409 conflict when user already has an active subscription", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A" },
      session: { id: "s1" },
    })
    const first = vi.fn().mockResolvedValueOnce({ id: "sub_existing" })
    const bind = vi.fn().mockReturnValue({ first })
    const prepare = vi.fn().mockReturnValue({ bind })
    const db = { prepare }

    const ctx = mockContext({ env: { DB: db, DODO_API_KEY: "k", DODO_USD_MONTHLY_PRODUCT_ID: "p" } })
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.error).toContain("already has an active premium subscription")
  })

  it("creates checkout for monthly plan with trial for new subscriber", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ checkout_url: "https://dodo.test/checkout/abc", session_id: "sess_1" }), { status: 200 })
    )

    const ctx = mockContext()
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.checkout_url).toBe("https://dodo.test/checkout/abc")
    expect(body.session_id).toBe("sess_1")
    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(callBody.subscription_data.trial_period_days).toBe(7)
  })

  it("uses the test API for the deployed test_mode environment name", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ checkout_url: "https://dodo.test/checkout/test", session_id: "sess_test" }), { status: 200 }),
    )

    const response = await onRequestPost(mockContext({
      env: { DB: mockContext().env.DB, DODO_API_KEY: "k", DODO_USD_MONTHLY_PRODUCT_ID: "p", DODO_ENVIRONMENT: "test_mode" },
    }))

    expect(response.status).toBe(200)
    expect(mockFetch.mock.calls[0][0]).toBe("https://test.dodopayments.com/checkouts")
  })

  it("omits trial for users who previously had a subscription", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    // First query (active sub check): null. Second query (prior sub check): exists.
    const first = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "sub_prior" })
    const bind = vi.fn().mockReturnValue({ first })
    const prepare = vi.fn().mockReturnValue({ bind })
    const db = { prepare }

    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ checkout_url: "https://dodo.test/checkout/abc", session_id: "sess_1" }), { status: 200 })
    )

    const ctx = mockContext({ env: { DB: db, DODO_API_KEY: "k", DODO_USD_MONTHLY_PRODUCT_ID: "p" } })
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(200)
    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(callBody.subscription_data).toBeUndefined()
  })

  it("includes existing dodo_customer_id in request", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: "dodo_cust_existing" },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ checkout_url: "https://dodo.test/checkout/ghi", session_id: "sess_3" }), { status: 200 })
    )

    const ctx = mockContext()
    await onRequestPost(ctx)
    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(callBody.customer.customer_id).toBe("dodo_cust_existing")
    expect(callBody.customer.email).toBeUndefined()
  })

  it("uses email+name when no dodo_customer_id", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "new@user.com", name: "New User", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ checkout_url: "https://dodo.test/checkout/jkl", session_id: "sess_4" }), { status: 200 })
    )

    const ctx = mockContext()
    await onRequestPost(ctx)
    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(callBody.customer.email).toBe("new@user.com")
    expect(callBody.customer.name).toBe("New User")
    expect(callBody.customer.customer_id).toBeUndefined()
  })

  it("includes user_id in metadata", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u_meta_1", email: "m@u.com", name: "M", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ checkout_url: "https://dodo.test/checkout/m", session_id: "sess_m" }), { status: 200 })
    )

    const ctx = mockContext()
    await onRequestPost(ctx)
    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(callBody.metadata.user_id).toBe("u_meta_1")
  })

  it("sets INR mandate floor to 999 for the checkout session", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ checkout_url: "https://dodo.test/checkout/inr", session_id: "sess_inr" }), { status: 200 })
    )

    const ctx = mockContext()
    await onRequestPost(ctx)
    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(callBody.mandate_min_amount_inr_paise).toBe(99900)
  })

  it("uses adaptive currency for the USD-anchored product", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ checkout_url: "https://dodo.test/checkout/usd", session_id: "sess_usd" }), { status: 200 })
    )

    await onRequestPost(mockContext())
    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(callBody.product_cart).toEqual([{ product_id: "prod_monthly_usd_123", quantity: 1 }])
    expect(callBody.billing_currency).toBeUndefined()
    expect(callBody.adaptive_currency_fees_inclusive).toBe(true)
  })

  it("returns 502 when Dodo API fails", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce(
      new Response("Bad request", { status: 400 })
    )

    const ctx = mockContext()
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(body.error).toBe("Failed to create checkout session")
  })

  it("returns 500 when product ID not configured", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })

    const ctx = mockContext({
      request: new Request("https://underleaf.xyz/api/payments/create-checkout", {
        method: "POST",
        body: JSON.stringify({ plan: "monthly" }),
      }),
      env: {
        DB: {} as D1Database,
        DODO_API_KEY: "key",
        DODO_USD_MONTHLY_PRODUCT_ID: "",
      },
    })
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toContain("not configured")
  })

  it("retries with a fresh customer when the stored one is stale", async () => {
    const first = vi.fn().mockResolvedValue(null)
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const bindMock = vi.fn().mockReturnValue({ first, run: runMock })
    const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
    const db = { prepare: prepareMock } as unknown as D1Database

    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: "stale_cust" },
      session: { id: "s1" },
    })
    mockFetch
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "NOT_FOUND", message: "Customer not found" }), { status: 404 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ checkout_url: "https://dodo.test/checkout/retry", session_id: "sess_retry" }), { status: 200 })
      )

    const res = await onRequestPost(mockContext({ env: { DB: db, DODO_API_KEY: "k", DODO_USD_MONTHLY_PRODUCT_ID: "p" } }))
    expect(res.status).toBe(200)
    expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining("SET dodo_customer_id = NULL"))
    const firstCall = JSON.parse(mockFetch.mock.calls[0][1].body)
    const secondCall = JSON.parse(mockFetch.mock.calls[1][1].body)
    expect(firstCall.customer.customer_id).toBe("stale_cust")
    expect(secondCall.customer.customer_id).toBeUndefined()
    expect(secondCall.customer.email).toBe("a@b.com")
  })

  it("does not retry when the failure is not a stale customer", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: "cust" },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "INTERNAL", message: "server error" }), { status: 500 })
    )

    const ctx = mockContext()
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(502)
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it("returns 500 when the Dodo API call throws", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockRejectedValueOnce(new Error("network down"))

    const res = await onRequestPost(mockContext())
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe("Internal server error")
  })
})
