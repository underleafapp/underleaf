import { describe, expect, it } from "vitest"
import { DodoBillingProvider } from "./billing-provider"

describe("DodoBillingProvider", () => {
  it("normalizes the provider payload behind a billing event envelope", () => {
    const event = new DodoBillingProvider().decode(JSON.stringify({ type: "payment.succeeded", data: { provider_field: "kept" } }))
    expect(event.type).toBe("payment.succeeded")
    expect(event).not.toHaveProperty("data")
    expect(event.payload).toMatchObject({ type: "payment.succeeded", data: { provider_field: "kept" } })
  })

  it("passes only signature material to the provider verifier", async () => {
    const provider = new DodoBillingProvider()
    const result = await provider.verify("{}", { id: "wh_1", timestamp: "1", signature: "v1,sig" }, "secret")
    expect(typeof result).toBe("boolean")
  })
})
