import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"

const { isTourCompleted, markTourCompleted, resetTourCompleted, applyUserOnboardingState, persistTourCompletion, markNewSignupPending, hasNewSignupPending, consumeNewSignupPending } = await import("./onboarding")

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete (window as any).underleafDesktop
})

describe("onboarding", () => {
  describe("new signup offer", () => {
    it("persists and consumes the pending signup marker once", () => {
      expect(hasNewSignupPending()).toBe(false)

      markNewSignupPending()
      expect(hasNewSignupPending()).toBe(true)
      expect(consumeNewSignupPending()).toBe(true)
      expect(hasNewSignupPending()).toBe(false)
      expect(consumeNewSignupPending()).toBe(false)
    })
  })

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
      const getItem = vi.spyOn(localStorage, "getItem").mockImplementation(() => {
        throw new Error("localStorage unavailable")
      })
      expect(isTourCompleted()).toBe(false)
      getItem.mockRestore()
    })

    it("handles localStorage setItem failure gracefully", () => {
      const setItem = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
        throw new Error("Quota exceeded")
      })
      expect(() => markTourCompleted()).not.toThrow()
      setItem.mockRestore()
    })

    it("handles localStorage removeItem failure gracefully", () => {
      const removeItem = vi.spyOn(localStorage, "removeItem").mockImplementation(() => {
        throw new Error("Quota exceeded")
      })
      expect(() => resetTourCompleted()).not.toThrow()
      removeItem.mockRestore()
    })
  })

  describe("per-user tour state", () => {
    it("marks the tour complete when the server says the account completed it", () => {
      applyUserOnboardingState({ onboarding_completed_at: 123456 })
      expect(isTourCompleted()).toBe(true)
    })

    it("clears the tour flag when signed out", () => {
      markTourCompleted()
      applyUserOnboardingState(null)
      expect(isTourCompleted()).toBe(false)
    })

    it("keeps the flag and migrates to the account when completed while anonymous", async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true })
      vi.stubGlobal("fetch", fetchMock)
      markTourCompleted()
      applyUserOnboardingState({ onboarding_completed_at: null })
      expect(isTourCompleted()).toBe(true)
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
      expect(fetchMock.mock.calls[0][0]).toBe(`${window.location.origin}/api/auth/onboarding-complete`)
    })

    it("does not persist when the server already recorded completion", () => {
      const fetchMock = vi.fn()
      vi.stubGlobal("fetch", fetchMock)
      applyUserOnboardingState({ onboarding_completed_at: 123456 })
      expect(isTourCompleted()).toBe(true)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it("does not persist for anonymous users", () => {
      const fetchMock = vi.fn()
      vi.stubGlobal("fetch", fetchMock)
      persistTourCompletion(null)
      persistTourCompletion(undefined)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it("persists a fresh completion for a signed-in user", async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true })
      vi.stubGlobal("fetch", fetchMock)
      persistTourCompletion({ onboarding_completed_at: null })
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    })

    it("uses the remote API and includes the Electron session cookie on desktop", async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true })
      vi.stubGlobal("fetch", fetchMock)
      ;(window as any).underleafDesktop = {}

      persistTourCompletion({ onboarding_completed_at: null })

      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
        "https://underleaf.xyz/api/auth/onboarding-complete",
        { method: "POST", credentials: "include" },
      ))
    })

    it("handles server persistence failure gracefully", async () => {
      const fetchMock = vi.fn().mockRejectedValue(new Error("network down"))
      vi.stubGlobal("fetch", fetchMock)
      expect(() => persistTourCompletion({ onboarding_completed_at: null })).not.toThrow()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  })
})
