import { describe, it, expect, beforeEach, vi } from "vitest"

const { isAnalyticsOptedOut } = await import("./consent-manager")

beforeEach(() => {
  localStorage.clear()
})

describe("consent-manager", () => {
  it("returns false by default", () => {
    expect(isAnalyticsOptedOut()).toBe(false)
  })

  it("keeps honouring an opt-out stored by an earlier version", () => {
    localStorage.setItem("underleaf:analytics-opt-out", "true")
    expect(isAnalyticsOptedOut()).toBe(true)
  })

  it("handles localStorage being unavailable", () => {
    const getItem = vi.spyOn(localStorage, "getItem").mockImplementation(() => {
      throw new Error("localStorage unavailable")
    })
    expect(isAnalyticsOptedOut()).toBe(false)
    getItem.mockRestore()
  })
})
