import { describe, expect, it } from "vitest"
import {
  dismissNotice,
  isAnalyticsOptedOut,
  isNoticeDismissed,
  setAnalyticsOptOut,
} from "./consent-manager"
import {
  applyUserOnboardingState,
  consumeNewSignupPending,
  hasNewSignupPending,
  isTourCompleted,
  markNewSignupPending,
  markTourCompleted,
  resetTourCompleted,
} from "./onboarding"
import { createFakeStoragePort } from "@/test/fake-storage-port"

describe("preference storage ports", () => {
  it("keeps consent state inside an injected local storage port", () => {
    const storage = createFakeStoragePort()

    expect(isAnalyticsOptedOut(storage)).toBe(false)
    setAnalyticsOptOut(true, storage)
    expect(isAnalyticsOptedOut(storage)).toBe(true)
    expect(storage.snapshot().get("underleaf:analytics-opt-out")).toBe("true")
    setAnalyticsOptOut(false, storage)
    expect(isAnalyticsOptedOut(storage)).toBe(false)

    dismissNotice(storage)
    expect(isNoticeDismissed(storage)).toBe(true)
  })

  it("keeps onboarding tour and signup state in their injected scopes", () => {
    const localStorage = createFakeStoragePort()
    const sessionStorage = createFakeStoragePort()

    expect(isTourCompleted(localStorage)).toBe(false)
    markTourCompleted(localStorage)
    expect(isTourCompleted(localStorage)).toBe(true)
    applyUserOnboardingState(null, localStorage)
    expect(isTourCompleted(localStorage)).toBe(false)
    resetTourCompleted(localStorage)

    expect(hasNewSignupPending(sessionStorage)).toBe(false)
    markNewSignupPending(sessionStorage)
    expect(hasNewSignupPending(sessionStorage)).toBe(true)
    expect(consumeNewSignupPending(sessionStorage)).toBe(true)
    expect(hasNewSignupPending(sessionStorage)).toBe(false)
    expect(consumeNewSignupPending(sessionStorage)).toBe(false)
    expect(localStorage.snapshot().size).toBe(0)
  })
})
