import { anonymousEvent } from "@/lib/analytics-privacy"
import { logger } from "@/lib/client-logger"

type PostHog = typeof import("posthog-js").default
let posthogPromise: Promise<PostHog> | null = null

function loadPostHog(): Promise<PostHog> {
  return posthogPromise ??= import("posthog-js").then((module) => module.default)
}

function withPostHog(action: (posthog: PostHog) => void): void {
  void loadPostHog().then(action).catch((error) => {
    logger.warn("[Analytics] posthog load failed", { error: String(error) })
  })
}

const POSTHOG_KEY = import.meta.env.VITE_POSTHOG_KEY
const POSTHOG_HOST = import.meta.env.VITE_POSTHOG_HOST
const APP_ENV = import.meta.env.VITE_APP_ENV || "development"

/**
 * Anonymous analytics. In the app, events go under the install id the CLI
 * passes in (no person profiles, no session recording, nothing stored in the
 * browser); on the website, under PostHog's anonymous id.
 */
export function initAnalytics(options: { distinctId?: string; properties?: Record<string, unknown> } = {}): void {
  if (!POSTHOG_KEY) return
  withPostHog((posthog) => {
    try {
      posthog.init(POSTHOG_KEY, {
        api_host: POSTHOG_HOST,
        person_profiles: "never",
        capture_pageview: false,
        capture_pageleave: true,
        respect_dnt: true,
        // Only the page views and named events below: nothing PostHog could
        // capture on its own (clicks, element text, recordings, performance
        // timings, errors) and nothing it would load from its servers.
        autocapture: false,
        rageclick: false,
        capture_dead_clicks: false,
        capture_heatmaps: false,
        capture_performance: false,
        capture_exceptions: false,
        disable_session_recording: true,
        disable_surveys: true,
        disable_product_tours: true,
        disable_web_experiments: true,
        disable_conversations: true,
        disable_external_dependency_loading: true,
        advanced_disable_flags: true,
        mask_all_text: true,
        mask_all_element_attributes: true,
        save_referrer: false,
        before_send: anonymousEvent,
        // No cookies: the website keeps PostHog's random id in local storage, the app keeps nothing.
        persistence: "localStorage",
        ...(options.distinctId ? { bootstrap: { distinctID: options.distinctId }, persistence: "memory" as const } : {}),
      })
      if (options.properties) posthog.register(options.properties)
    } catch (error) {
      logger.warn("[Analytics] init failed", { error: String(error) })
    }
  })
}

/** Stop (or resume) sending events from this page, e.g. when Settings switches analytics off. */
export function setAnalyticsCapturing(enabled: boolean): void {
  if (!POSTHOG_KEY) return
  withPostHog((posthog) => {
    try { if (enabled) posthog.opt_in_capturing(); else posthog.opt_out_capturing() }
    catch (error) { logger.warn("[Analytics] failed to change capturing", { error: String(error) }) }
  })
}

export function capturePageView(): void {
  if (!POSTHOG_KEY) return
  withPostHog((posthog) => {
    try { posthog.capture("$pageview") }
    catch (error) { logger.warn("[Analytics] failed to capture pageview", { error: String(error) }) }
  })
}

// With capture_pageview: false PostHog never instruments SPA route changes, so
// it would never emit $pageleave on in-app navigation (only on pagehide).
// Fire it manually for the route being left, passing the left URL explicitly
// since window.location has already moved on by the time this runs.
export function capturePageLeave(url?: string): void {
  if (!POSTHOG_KEY) return
  withPostHog((posthog) => {
    try { posthog.capture("$pageleave", url ? { $current_url: url } : {}) }
    catch (error) { logger.warn("[Analytics] failed to capture pageleave", { error: String(error) }) }
  })
}

export function trackEvent(event: string, properties?: Record<string, unknown>): void {
  if (import.meta.env.DEV) {
    logger.debug(`[Analytics] ${event}`, properties ?? undefined)
  }
  if (!POSTHOG_KEY) return
  withPostHog((posthog) => {
    try { posthog.capture(event, { ...properties, environment: APP_ENV }) }
    catch (error) { logger.warn(`[Analytics] failed to capture ${event}`, { error: String(error) }) }
  })
}

export const Analytics = {
  exportPdf(): void {
    trackEvent("export_pdf")
  },

  themeChanged(theme: string): void {
    trackEvent("theme_changed", { theme })
  },

  tourStarted(): void {
    trackEvent("tour_started")
  },

  tourCompleted(): void {
    trackEvent("tour_completed")
  },

  tourSkipped(): void {
    trackEvent("tour_skipped")
  },
}
