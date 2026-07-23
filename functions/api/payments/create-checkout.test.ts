import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost } from "./create-checkout"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

import { getSessionUser } from "../utils/auth"

const mockFetch = vi.fn()
globalThis.fetch = mockFetch

function mockContext(overrides?: Record<string, unknown>) {
  return {
    request: new Request("https://underleaf.xyz/api/payments/create-checkout", {
      method: "POST",
      body: JSON.stringify({ plan: "monthly" }),
    }),
    env: {
      DB: {} as D1Database,
      DODO_API_KEY: "dodo_key_123",
      DODO_MONTHLY_PRODUCT_ID: "prod_monthly_123",
      DODO_QUARTERLY_PRODUCT_ID: "prod_quarterly_123",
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

  it("creates checkout for monthly plan", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ checkout_url: "https://dodo.test/checkout/abc", session_id: "sess_1" }),
    })

    const ctx = mockContext()
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.checkout_url).toBe("https://dodo.test/checkout/abc")
    expect(body.session_id).toBe("sess_1")
  })

  it("uses quarterly product when plan is quarterly", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: "dodo_cust_1" },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ checkout_url: "https://dodo.test/checkout/def", session_id: "sess_2" }),
    })

    const ctx = mockContext({
      request: new Request("https://underleaf.xyz/api/payments/create-checkout", {
        method: "POST",
        body: JSON.stringify({ plan: "quarterly" }),
      }),
    })
    await onRequestPost(ctx)
    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(callBody.product_cart[0].product_id).toBe("prod_quarterly_123")
  })

  it("includes existing dodo_customer_id in request", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: "dodo_cust_existing" },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ checkout_url: "https://dodo.test/checkout/ghi", session_id: "sess_3" }),
    })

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
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ checkout_url: "https://dodo.test/checkout/jkl", session_id: "sess_4" }),
    })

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
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ checkout_url: "https://dodo.test/checkout/mno", session_id: "sess_5" }),
    })

    const ctx = mockContext()
    await onRequestPost(ctx)
    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(callBody.metadata.user_id).toBe("u_meta_1")
  })

  it("returns 502 when Dodo API fails", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: () => Promise.resolve("Bad request"),
    })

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
        DODO_MONTHLY_PRODUCT_ID: "",
        DODO_QUARTERLY_PRODUCT_ID: "",
      },
    })
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toContain("not configured")
  })
})
