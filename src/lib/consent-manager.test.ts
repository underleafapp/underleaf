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

    it("returns true after opting out", () => {
      setAnalyticsOptOut(true)
      expect(isAnalyticsOptedOut()).toBe(true)
    })

    it("returns false after opting back in", () => {
      setAnalyticsOptOut(true)
      setAnalyticsOptOut(false)
      expect(isAnalyticsOptedOut()).toBe(false)
    })

    it("persists across calls (reads from localStorage)", () => {
      setAnalyticsOptOut(true)
      expect(isAnalyticsOptedOut()).toBe(true)
      expect(localStorage.getItem("underleaf:analytics-opt-out")).toBe("true")
    })

    it("removes the key when opting back in", () => {
      setAnalyticsOptOut(true)
      setAnalyticsOptOut(false)
      expect(localStorage.getItem("underleaf:analytics-opt-out")).toBeNull()
    })

    it("handles localStorage being unavailable", () => {
      const getItem = vi.spyOn(localStorage, "getItem").mockImplementation(() => {
        throw new Error("localStorage unavailable")
      })
      expect(isAnalyticsOptedOut()).toBe(false)
      getItem.mockRestore()
    })

    it("handles localStorage setItem failure gracefully", () => {
      const setItem = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
        throw new Error("Quota exceeded")
      })
      expect(() => setAnalyticsOptOut(true)).not.toThrow()
      setItem.mockRestore()
    })
  })

  describe("notice dismissal", () => {
    it("returns false by default", () => {
      expect(isNoticeDismissed()).toBe(false)
    })

    it("returns true after dismiss", () => {
      dismissNotice()
      expect(isNoticeDismissed()).toBe(true)
    })

    it("persists the dismissal", () => {
      dismissNotice()
      expect(localStorage.getItem("underleaf:cookie-notice-dismissed")).toBe("true")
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