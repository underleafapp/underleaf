import { describe, it, expect, vi, beforeEach } from "vitest"
import { render } from "@testing-library/react"

const { routerState, mockAuth, mockAnalytics, mockSentry, mockConsent } = vi.hoisted(() => ({
  routerState: { href: "/" },
  mockAuth: { effectiveUserId: "anon-1" },
  mockAnalytics: {
    initAnalytics: vi.fn(),
    identifyUser: vi.fn(),
    capturePageView: vi.fn(),
    capturePageLeave: vi.fn(),
    startSessionRecording: vi.fn(),
    stopSessionRecording: vi.fn(),
  },
  mockSentry: { setSentryUser: vi.fn() },
  mockConsent: { isAnalyticsOptedOut: vi.fn(() => false) },
}))

vi.mock("@tanstack/react-router", () => ({
  useRouterState: () => routerState.href,
}))

vi.mock("@/lib/auth", () => ({
  useAuth: () => mockAuth,
}))

vi.mock("@/lib/analytics", () => mockAnalytics)

vi.mock("@/lib/sentry", () => mockSentry)

vi.mock("@/lib/consent-manager", () => mockConsent)

import { AnalyticsProvider } from "./analytics-provider"

function renderProvider() {
  return render(
    <AnalyticsProvider>
      <div>child</div>
    </AnalyticsProvider>
  )
}

describe("AnalyticsProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routerState.href = "/"
    mockAuth.effectiveUserId = "anon-1"
    mockConsent.isAnalyticsOptedOut.mockReturnValue(false)
  })

  it("initializes, identifies, and captures the initial pageview when tracking is enabled", () => {
    renderProvider()

    expect(mockAnalytics.initAnalytics).toHaveBeenCalledTimes(1)
    expect(mockAnalytics.identifyUser).toHaveBeenCalledWith("anon-1")
    expect(mockSentry.setSentryUser).toHaveBeenCalledWith("anon-1")
    expect(mockAnalytics.capturePageView).toHaveBeenCalledTimes(1)
    expect(mockAnalytics.startSessionRecording).toHaveBeenCalledTimes(1)
  })

  it("captures a pageview and a pageleave when the route changes", () => {
    const { rerender } = renderProvider()
    expect(mockAnalytics.capturePageView).toHaveBeenCalledTimes(1)

    routerState.href = "/editor/doc-1"
    rerender(
      <AnalyticsProvider>
        <div>child</div>
      </AnalyticsProvider>
    )

    expect(mockAnalytics.capturePageLeave).toHaveBeenCalledTimes(1)
    expect(mockAnalytics.capturePageLeave).toHaveBeenCalledWith("/")
    expect(mockAnalytics.capturePageView).toHaveBeenCalledTimes(2)
  })

  it("does not re-capture the current page when consent is toggled back on", () => {
    const { rerender } = renderProvider()
    expect(mockAnalytics.capturePageView).toHaveBeenCalledTimes(1)

    mockConsent.isAnalyticsOptedOut.mockReturnValue(true)
    rerender(
      <AnalyticsProvider>
        <div>child</div>
      </AnalyticsProvider>
    )
    mockConsent.isAnalyticsOptedOut.mockReturnValue(false)
    rerender(
      <AnalyticsProvider>
        <div>child</div>
      </AnalyticsProvider>
    )

    // The page was already tracked before opting out — flipping consent back
    // on must not fire a duplicate pageview (or a stray pageleave).
    expect(mockAnalytics.capturePageView).toHaveBeenCalledTimes(1)
    expect(mockAnalytics.capturePageLeave).not.toHaveBeenCalled()
  })

  it("does not fire a pageleave for a page left while opted out", () => {
    const { rerender } = renderProvider()
    expect(mockAnalytics.capturePageView).toHaveBeenCalledTimes(1)

    // Opt out on "/", then navigate away — the navigation is invisible to the
    // tracker because capture is gated on consent.
    mockConsent.isAnalyticsOptedOut.mockReturnValue(true)
    rerender(
      <AnalyticsProvider>
        <div>child</div>
      </AnalyticsProvider>
    )
    routerState.href = "/editor/doc-1"
    rerender(
      <AnalyticsProvider>
        <div>child</div>
      </AnalyticsProvider>
    )

    mockConsent.isAnalyticsOptedOut.mockReturnValue(false)
    rerender(
      <AnalyticsProvider>
        <div>child</div>
      </AnalyticsProvider>
    )

    // No $pageleave for "/" — the user left it without consent, and pairing
    // a pageleave with the old pageview would pollute the funnel. The page
    // the user is on now was never tracked under consent, so it gets one
    // fresh $pageview.
    expect(mockAnalytics.capturePageLeave).not.toHaveBeenCalled()
    expect(mockAnalytics.capturePageView).toHaveBeenCalledTimes(2)
    expect(mockAnalytics.capturePageView).toHaveBeenLastCalledWith()
  })

  it("does not capture a duplicate pageview for an unchanged route", () => {
    const { rerender } = renderProvider()
    expect(mockAnalytics.capturePageView).toHaveBeenCalledTimes(1)

    rerender(
      <AnalyticsProvider>
        <div>child</div>
      </AnalyticsProvider>
    )

    expect(mockAnalytics.capturePageView).toHaveBeenCalledTimes(1)
  })

  it("captures nothing when opted out, then resumes on opt-in", () => {
    mockConsent.isAnalyticsOptedOut.mockReturnValue(true)
    const { rerender } = renderProvider()

    expect(mockAnalytics.initAnalytics).not.toHaveBeenCalled()
    expect(mockAnalytics.identifyUser).not.toHaveBeenCalled()
    expect(mockAnalytics.capturePageView).not.toHaveBeenCalled()
    expect(mockAnalytics.startSessionRecording).not.toHaveBeenCalled()

    mockConsent.isAnalyticsOptedOut.mockReturnValue(false)
    rerender(
      <AnalyticsProvider>
        <div>child</div>
      </AnalyticsProvider>
    )

    expect(mockAnalytics.initAnalytics).toHaveBeenCalledTimes(1)
    expect(mockAnalytics.capturePageView).toHaveBeenCalledTimes(1)
    expect(mockAnalytics.startSessionRecording).toHaveBeenCalledTimes(1)
  })

  it("re-identifies when the effective user id changes", () => {
    const { rerender } = renderProvider()
    expect(mockAnalytics.identifyUser).toHaveBeenCalledWith("anon-1")

    mockAuth.effectiveUserId = "user-123"
    rerender(
      <AnalyticsProvider>
        <div>child</div>
      </AnalyticsProvider>
    )

    expect(mockAnalytics.identifyUser).toHaveBeenCalledWith("user-123")
    expect(mockAnalytics.identifyUser).toHaveBeenCalledTimes(2)
  })

  it("stops session recording when the user opts out", () => {
    const { rerender } = renderProvider()
    expect(mockAnalytics.startSessionRecording).toHaveBeenCalledTimes(1)

    mockConsent.isAnalyticsOptedOut.mockReturnValue(true)
    rerender(
      <AnalyticsProvider>
        <div>child</div>
      </AnalyticsProvider>
    )

    expect(mockAnalytics.stopSessionRecording).toHaveBeenCalledTimes(1)
  })
})