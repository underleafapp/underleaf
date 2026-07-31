import { describe, it, expect, beforeEach, vi } from "vitest"

const { isTourCompleted, markTourCompleted, resetTourCompleted } = await import("./onboarding")

beforeEach(() => {
  localStorage.clear()
})

describe("onboarding", () => {
  describe("tour completion flag", () => {
    it("returns false by default", () => {
      expect(isTourCompleted()).toBe(false)
    })

    it("returns true after marking the tour completed", () => {
      markTourCompleted()
      expect(isTourCompleted()).toBe(true)
      expect(localStorage.getItem("underleaf:tour-completed")).toBe("true")
    })

    it("returns false after reset", () => {
      markTourCompleted()
      resetTourCompleted()
      expect(isTourCompleted()).toBe(false)
    })

    it("handles localStorage being unavailable", () => {
      const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("localStorage unavailable")
      })
      expect(isTourCompleted()).toBe(false)
      getItem.mockRestore()
    })

    it("handles localStorage setItem failure gracefully", () => {
      const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("Quota exceeded")
      })
      expect(() => markTourCompleted()).not.toThrow()
      setItem.mockRestore()
    })

    it("handles localStorage removeItem failure gracefully", () => {
      const removeItem = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
        throw new Error("Quota exceeded")
      })
      expect(() => resetTourCompleted()).not.toThrow()
      removeItem.mockRestore()
    })
  })
})
