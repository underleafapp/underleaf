import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost } from "./portal"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

import { getSessionUser } from "../utils/auth"

const mockFetch = vi.fn()
globalThis.fetch = mockFetch

function mockContext(overrides?: Record<string, unknown>) {
  const db = {
    prepare: vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnValue({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({}),
      }),
    }),
  } as unknown as D1Database

  return {
    request: new Request("https://underleaf.xyz/api/payments/portal", { method: "POST" }),
    env: { DB: db, DODO_API_KEY: "dodo_key_123" },
    data: {
      logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
    },
    ...overrides,
  } as any
}

describe("portal onRequestPost", () => {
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

  it("returns portal_url when dodo_customer_id is on user", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: "dodo_cust_1" },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ link: "https://dodo.test/portal/abc" }),
    })

    const ctx = mockContext()
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.portal_url).toBe("https://dodo.test/portal/abc")
  })

  it("uses the test API for the deployed test_mode environment name", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: "dodo_cust_1" },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ link: "https://dodo.test/portal/test" }),
    })

    const response = await onRequestPost(mockContext({
      env: { DB: mockContext().env.DB, DODO_API_KEY: "key", DODO_ENVIRONMENT: "test_mode" },
    }))

    expect(response.status).toBe(200)
    expect(mockFetch.mock.calls[0][0]).toContain("https://test.dodopayments.com/customers/dodo_cust_1/")
  })

  it("looks up dodo_customer_id from subscriptions when not on user", async () => {
    const firstMock = vi.fn()
      .mockResolvedValueOnce({ dodo_customer_id: "dodo_from_sub" })

    const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: vi.fn().mockResolvedValue({}) })
    const db = { prepare: vi.fn().mockReturnValue({ bind: bindMock }) } as unknown as D1Database

    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ link: "https://dodo.test/portal/def" }),
    })

    const ctx = mockContext({ env: { DB: db, DODO_API_KEY: "key" } })
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(200)
  })

  it("looks up customer from Dodo API when no local customer ID", async () => {
    const db = {
      prepare: vi.fn().mockReturnValue({
        bind: vi.fn().mockReturnValue({
          first: vi.fn().mockResolvedValue(null),
          run: vi.fn().mockResolvedValue({}),
        }),
      }),
    } as unknown as D1Database

    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "api@lookup.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ items: [{ customer_id: "dodo_from_api" }] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ link: "https://dodo.test/portal/ghi" }),
      })

    const ctx = mockContext({ env: { DB: db, DODO_API_KEY: "key" } })
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(200)
  })

  it("returns 400 when no Dodo customer ID resolved", async () => {
    const db = {
      prepare: vi.fn().mockReturnValue({
        bind: vi.fn().mockReturnValue({
          first: vi.fn().mockResolvedValue(null),
          run: vi.fn().mockResolvedValue({}),
        }),
      }),
    } as unknown as D1Database

    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "no@customer.com", name: "A", dodo_customer_id: null },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ items: [] }),
    })

    const ctx = mockContext({ env: { DB: db, DODO_API_KEY: "key" } })
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe("No Dodo customer ID found")
  })

  it("returns 502 when Dodo portal API fails", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "A", dodo_customer_id: "dodo_cust_1" },
      session: { id: "s1" },
    })
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: () => Promise.resolve("Server error"),
    })

    const ctx = mockContext()
    const res = await onRequestPost(ctx)
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(body.error).toBe("Failed to create portal session")
  })
})
