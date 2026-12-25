import { describe, it, expect, beforeEach, vi } from "vitest"

const { isAnalyticsOptedOut, setAnalyticsOptOut, isNoticeDismissed, dismissNotice } = await import("./consent-manager")

beforeEach(() => {
  localStorage.clear()
})

describe("consent-manager", () => {
  describe("analytics opt-out", () => {
    it("returns false by default", () => {
      expect(isAnalyticsOptedOut()).toBe(false)
    })

    it("handles localStorage being unavailable", () => {
      const getItem = vi.spyOn(localStorage, "getItem").mockImplementation(() => {
        throw new Error("localStorage unavailable")
      })
      expect(isAnalyticsOptedOut()).toBe(false)
      getItem.mockRestore()
    })
  })

  describe("notice dismissal", () => {
    it("returns false by default", () => {
      expect(isNoticeDismissed()).toBe(false)
    })

    it("handles localStorage being unavailable", () => {
      const getItem = vi.spyOn(localStorage, "getItem").mockImplementation(() => {
        throw new Error("localStorage unavailable")
      })
      expect(isNoticeDismissed()).toBe(false)
      getItem.mockRestore()
    })
  })
})