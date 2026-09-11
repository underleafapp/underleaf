import { describe, expect, it, vi } from "vitest"
import {
  DODO_LIVE_API,
  DODO_TEST_API,
  DodoClient,
  createDodoConfig,
  normalizeDodoMode,
} from "./dodo-client"

describe("Dodo configuration", () => {
  it.each([
    [undefined, "live"],
    ["live", "live"],
    ["test", "test"],
    ["test_mode", "test"],
    ["unexpected", "live"],
  ] as const)("normalizes %s to %s", (value, expected) => {
    expect(normalizeDodoMode(value)).toBe(expected)
  })

  it("selects one typed base URL and preserves the API key", () => {
    expect(createDodoConfig({ DODO_API_KEY: "live-key" })).toEqual({
      apiKey: "live-key",
      mode: "live",
      baseUrl: DODO_LIVE_API,
    })
    expect(createDodoConfig({ DODO_API_KEY: "test-key", DODO_ENVIRONMENT: "test_mode" })).toEqual({
      apiKey: "test-key",
      mode: "test",
      baseUrl: DODO_TEST_API,
    })
    expect(createDodoConfig({})).toBeNull()
  })
})

describe("DodoClient", () => {
  it("uses typed checkout and portal request boundaries", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 200 })) as unknown as typeof fetch
    const client = new DodoClient({ apiKey: "key", mode: "test", baseUrl: DODO_TEST_API }, fetcher)

    await client.createCheckout({
      product_cart: [{ product_id: "p1", quantity: 1 }],
      customer: { email: "user@example.com", name: "User" },
      adaptive_currency_fees_inclusive: true,
      mandate_min_amount_inr_paise: 99_900,
      minimal_address: true,
      return_url: "https://app.test/success",
      cancel_url: "https://app.test/cancel",
      metadata: { user_id: "u1" },
    })
    await client.createPortalSession("cust/1", "https://app.test/settings")

    expect(fetcher).toHaveBeenNthCalledWith(1, `${DODO_TEST_API}/checkouts`, expect.objectContaining({ method: "POST" }))
    const checkoutInit = fetcher.mock.calls[0][1] as RequestInit
    expect(new Headers(checkoutInit.headers).get("Authorization")).toBe("Bearer key")
    expect(new Headers(checkoutInit.headers).get("Content-Type")).toBe("application/json")
    expect(fetcher).toHaveBeenNthCalledWith(2, `${DODO_TEST_API}/customers/cust/1/customer-portal/session?return_url=https%3A%2F%2Fapp.test%2Fsettings`, expect.objectContaining({ method: "POST" }))
    const portalInit = fetcher.mock.calls[1][1] as RequestInit
    expect(new Headers(portalInit.headers).get("Authorization")).toBe("Bearer key")
  })

  it("uses the cancellation boundary for account cleanup", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 200 })) as unknown as typeof fetch
    const client = new DodoClient({ apiKey: "key", mode: "live", baseUrl: DODO_LIVE_API }, fetcher)
    await client.cancelSubscription("sub/1")
    expect(fetcher).toHaveBeenCalledWith(`${DODO_LIVE_API}/subscriptions/sub/1`, expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ status: "cancelled" }),
    }))
  })
})
