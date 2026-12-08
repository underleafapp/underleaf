import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockPostHog = {
  init: vi.fn(),
  register: vi.fn(),
  opt_in_capturing: vi.fn(),
  opt_out_capturing: vi.fn(),
  capture: vi.fn(),
}

vi.mock("posthog-js", () => ({
  default: mockPostHog,
}))

async function flushMicrotasks() {
  await vi.dynamicImportSettled()
  await Promise.resolve()
  await Promise.resolve()
}

describe("analytics", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    localStorage.clear()
    delete window.__UNDERLEAF_LOCAL__
    import.meta.env.VITE_POSTHOG_KEY = "phc_test_key"
    import.meta.env.VITE_POSTHOG_HOST = "https://eu.posthog.com"
    import.meta.env.VITE_APP_ENV = "production"
  })

  afterEach(() => {
    delete window.__UNDERLEAF_LOCAL__
  })

  it("initializes once, captures events, and ignores init/events when opted out", async () => {
    const { initAnalytics, setAnalyticsCapturing, capturePageView, capturePageLeave, trackEvent } = await import("./analytics")

    initAnalytics({ distinctId: "inst-1", properties: { surface: "app", app_version: "0.4.5" } })
    await flushMicrotasks()

    expect(mockPostHog.init).toHaveBeenCalledTimes(1)
    expect(mockPostHog.init).toHaveBeenCalledWith("phc_test_key", expect.objectContaining({
      api_host: "https://eu.posthog.com",
      bootstrap: { distinctID: "inst-1" },
      persistence: "memory",
      disable_session_recording: true,
    }))
    expect(mockPostHog.register).toHaveBeenCalledWith({ surface: "app", app_version: "0.4.5" })

    capturePageView()
    capturePageLeave("/live/:session")
    trackEvent("export_pdf")
    await flushMicrotasks()
    expect(mockPostHog.capture).toHaveBeenCalledWith("$pageview")
    expect(mockPostHog.capture).toHaveBeenCalledWith("$pageleave", { $current_url: "/live/:session" })
    expect(mockPostHog.capture).toHaveBeenCalledWith("export_pdf", { environment: "production" })

    // Opt out at runtime.
    localStorage.setItem("underleaf:analytics-opt-out", "true")
    setAnalyticsCapturing(false)
    await flushMicrotasks()
    expect(mockPostHog.opt_out_capturing).toHaveBeenCalledTimes(1)

    mockPostHog.capture.mockClear()
    capturePageView()
    capturePageLeave("/")
    trackEvent("manual_save", { node_count: 3 })
    await flushMicrotasks()
    expect(mockPostHog.capture).not.toHaveBeenCalled()

    // Opt back in: resumes capturing instead of re-calling posthog.init.
    localStorage.removeItem("underleaf:analytics-opt-out")
    initAnalytics({ distinctId: "inst-1", properties: { surface: "app" } })
    await flushMicrotasks()
    expect(mockPostHog.init).toHaveBeenCalledTimes(1)
    expect(mockPostHog.opt_in_capturing).toHaveBeenCalledTimes(1)
  })

  it("never loads or calls posthog when opted out initially", async () => {
    window.__UNDERLEAF_LOCAL__ = { apiVersion: 1 }
    const { initAnalytics, setAnalyticsCapturing, capturePageView, trackEvent } = await import("./analytics")

    initAnalytics()
    setAnalyticsCapturing(false)
    capturePageView()
    trackEvent("export_pdf")
    await flushMicrotasks()

    expect(mockPostHog.init).not.toHaveBeenCalled()
    expect(mockPostHog.opt_out_capturing).not.toHaveBeenCalled()
    expect(mockPostHog.capture).not.toHaveBeenCalled()
  })
})
