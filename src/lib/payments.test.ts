import { describe, it, expect, vi, beforeEach } from "vitest"
import { createCheckoutSession, createPortalSession, checkDocxExport } from "./payments"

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
    await expect(createCheckoutSession("monthly")).rejects.toThrow("Invalid plan")
  })

  it("throws generic error when response body has no error field", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: () => Promise.resolve({}),
    })
    await expect(createCheckoutSession("monthly")).rejects.toThrow("Failed to create checkout session")
  })

  it("throws when checkout_url is missing or invalid in response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ session_id: "sess_1" }),
    })
    await expect(createCheckoutSession("monthly")).rejects.toThrow("Invalid checkout response from server")
  })

  it("sends plan in request body", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ checkout_url: "https://dodo.test/checkout/abc", session_id: "sess_1" }),
    })
    await createCheckoutSession("monthly")
    expect(mockFetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ plan: "monthly" }),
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

  it("throws when portal_url is missing or invalid in response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({}),
    })
    await expect(createPortalSession()).rejects.toThrow("Invalid portal response from server")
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

describe("checkDocxExport", () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it("returns the parsed response on success", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ allowed: true, remaining: 2 }),
    })
    await expect(checkDocxExport()).resolves.toEqual({ allowed: true, remaining: 2 })
  })

  it("denies the export on a non-OK response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: () => Promise.resolve({ error: "quota exceeded" }),
    })
    await expect(checkDocxExport()).resolves.toEqual({ allowed: false, remaining: 0 })
  })

  it("denies the export when the JSON body is unparseable", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.reject(new SyntaxError("Unexpected token")),
    })
    await expect(checkDocxExport()).resolves.toEqual({ allowed: false, remaining: 0 })
  })

  it("denies the export when the request rejects", async () => {
    mockFetch.mockRejectedValueOnce(new TypeError("network down"))
    await expect(checkDocxExport()).rejects.toThrow("network down")
  })
})
