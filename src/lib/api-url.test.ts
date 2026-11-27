import { describe, it, expect } from "vitest"
import { getApiCredentials, getApiUrl } from "./api-url"

describe("getApiUrl", () => {
  it("returns an absolute path on the app origin", () => {
    const origin = window.location.origin
    expect(getApiUrl("/api/agent")).toBe(`${origin}/api/agent`)
    expect(getApiUrl("/api/sessions")).toBe(`${origin}/api/sessions`)
    expect(getApiCredentials()).toBe("same-origin")
  })
})
