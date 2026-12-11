import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render } from "@testing-library/react"

const { routerState, mockAnalytics, mockConsent } = vi.hoisted(() => ({
  routerState: { pathname: "/" },
  mockAnalytics: { initAnalytics: vi.fn(), capturePageView: vi.fn(), capturePageLeave: vi.fn() },
  mockConsent: { isAnalyticsOptedOut: vi.fn(() => false) },
}))

vi.mock("@tanstack/react-router", () => ({
  useRouterState: ({ select }: { select: (state: { location: { pathname: string } }) => string }) => select({ location: { pathname: routerState.pathname } }),
}))
vi.mock("@/lib/analytics", () => mockAnalytics)
vi.mock("@/lib/consent-manager", () => mockConsent)

import { AnalyticsProvider } from "./analytics-provider"

const renderProvider = () => render(<AnalyticsProvider><div>child</div></AnalyticsProvider>)

describe("AnalyticsProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routerState.pathname = "/"
    mockConsent.isAnalyticsOptedOut.mockReturnValue(false)
  })
  afterEach(() => { delete window.__UNDERLEAF_LOCAL__ })

  it("initializes anonymously on the website and captures the first pageview", () => {
    renderProvider()
    expect(mockAnalytics.initAnalytics).toHaveBeenCalledWith({ properties: { surface: "web" } })
    expect(mockAnalytics.capturePageView).toHaveBeenCalledTimes(1)
  })

  it("uses the CLI's install id in the app", () => {
    window.__UNDERLEAF_LOCAL__ = { apiVersion: 1, telemetry: { installId: "11111111-1111-4111-8111-111111111111", version: "1.2.3" } }
    renderProvider()
    expect(mockAnalytics.initAnalytics).toHaveBeenCalledWith({ distinctId: "11111111-1111-4111-8111-111111111111", properties: { surface: "app", app_version: "1.2.3" } })
  })

  it("never reports editor session ids in page paths", () => {
    routerState.pathname = "/live/0d6f7c1e-0000-4000-8000-000000000000"
    const view = renderProvider()
    routerState.pathname = "/"
    view.rerender(<AnalyticsProvider><div>child</div></AnalyticsProvider>)
    expect(mockAnalytics.capturePageLeave).toHaveBeenCalledWith("/live/:session")
  })

  it("does nothing when analytics are off", () => {
    mockConsent.isAnalyticsOptedOut.mockReturnValue(true)
    renderProvider()
    expect(mockAnalytics.initAnalytics).not.toHaveBeenCalled()
    expect(mockAnalytics.capturePageView).not.toHaveBeenCalled()
  })
})
