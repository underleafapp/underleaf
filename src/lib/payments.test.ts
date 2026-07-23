import { describe, it, expect, vi, beforeEach } from "vitest"
import { createCheckoutSession, createPortalSession } from "./payments"

const mockFetch = vi.fn()
globalThis.fetch = mockFetch

describe("createCheckoutSession", () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it("returns checkout_url on success", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ checkout_url: "https://dodo.test/checkout/abc", session_id: "sess_1" }),
    })
    const url = await createCheckoutSession("monthly")
    expect(url).toBe("https://dodo.test/checkout/abc")
  })

  it("throws on non-ok response with error body", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: () => Promise.resolve({ error: "Invalid plan" }),
    })
    await expect(createCheckoutSession("quarterly")).rejects.toThrow("Invalid plan")
  })

  it("throws generic error when response body has no error field", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: () => Promise.resolve({}),
    })
    await expect(createCheckoutSession("monthly")).rejects.toThrow("Failed to create checkout session")
  })

  it("sends plan in request body", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ checkout_url: "https://dodo.test/checkout/abc", session_id: "sess_1" }),
    })
    await createCheckoutSession("quarterly")
    expect(mockFetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ plan: "quarterly" }),
      }),
    )
  })
})

describe("createPortalSession", () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it("returns portal_url on success", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ portal_url: "https://dodo.test/portal/abc" }),
    })
    const url = await createPortalSession()
    expect(url).toBe("https://dodo.test/portal/abc")
  })

  it("throws on non-ok response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: () => Promise.resolve({ error: "No customer ID" }),
    })
    await expect(createPortalSession()).rejects.toThrow("No customer ID")
  })

  it("uses POST method", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ portal_url: "https://dodo.test/portal/abc" }),
    })
    await createPortalSession()
    expect(mockFetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: "POST" }),
    )
  })
})
