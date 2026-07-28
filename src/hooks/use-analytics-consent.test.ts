import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, act } from "@testing-library/react"
import { useAnalyticsConsent } from "./use-analytics-consent"

vi.mock("posthog-js", () => ({
  default: { opt_out_capturing: vi.fn(), opt_in_capturing: vi.fn() },
}))

describe("useAnalyticsConsent", () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it("returns default consent state (opted in)", () => {
    const { result } = renderHook(() => useAnalyticsConsent())
    expect(result.current.analyticsOptedOut).toBe(false)
  })

  it("allows opting out", () => {
    const { result } = renderHook(() => useAnalyticsConsent())
    act(() => { result.current.setAnalyticsOptOut(true) })
    expect(result.current.analyticsOptedOut).toBe(true)
  })

  it("persists opt-out to localStorage", () => {
    const { result } = renderHook(() => useAnalyticsConsent())
    act(() => { result.current.setAnalyticsOptOut(true) })

    const { result: result2 } = renderHook(() => useAnalyticsConsent())
    expect(result2.current.analyticsOptedOut).toBe(true)
  })
})
