import * as Sentry from "@sentry/react"
import { isAnalyticsOptedOut } from "@/lib/consent-manager"
import { desktopApp } from "@/lib/desktop-app"
import { localTelemetry } from "@/lib/product-mode"

const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN
const APP_ENV = import.meta.env.VITE_APP_ENV || "development"
const DEFAULT_APP_VERSION = "1.0.0"
let initialized = false

function resolveAppVersion(): string {
  return localTelemetry()?.version || desktopApp()?.appVersion || import.meta.env.VITE_APP_VERSION || DEFAULT_APP_VERSION
}

function setClientEnabled(enabled: boolean): void {
  const client = typeof Sentry.getClient === "function" ? Sentry.getClient() : undefined
  if (client) client.getOptions().enabled = enabled
}

export function initSentry() {
  // Crash reports follow the analytics choice (`underleaf telemetry` / Settings in the app).
  if (!SENTRY_DSN || isAnalyticsOptedOut()) return
  if (initialized) {
    setClientEnabled(true)
    return
  }

  initialized = true
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: APP_ENV,
    release: `underleaf@${resolveAppVersion()}`,
    tracesSampleRate: APP_ENV === "production" ? 0.1 : 1.0,
    // Replay/rrweb is intentionally opt-in. Loading it for every production
    // session adds a large startup/runtime tax and can capture sensitive
    // document content; enable it only through a dedicated diagnostic build.
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    integrations: APP_ENV === "production"
      ? [Sentry.browserTracingIntegration()]
      : [],
    beforeSend: (event) => (isAnalyticsOptedOut() ? null : event),
  })
}

/** Update Sentry immediately when the person changes their analytics choice. */
export function syncSentryConsent() {
  if (!SENTRY_DSN) return
  if (isAnalyticsOptedOut()) {
    setClientEnabled(false)
    Sentry.setUser(null)
    return
  }
  initSentry()
}

export function setSentryUser(userId: string | null) {
  if (!SENTRY_DSN) return
  if (userId && !isAnalyticsOptedOut()) {
    Sentry.setUser({ id: userId })
  } else {
    Sentry.setUser(null)
  }
}

export function captureSentryException(error: Error, context?: Record<string, unknown>, fingerprint?: string[]) {
  if (!SENTRY_DSN || isAnalyticsOptedOut()) return
  initSentry()
  Sentry.withScope((scope) => {
    if (context) scope.setExtras(context)
    if (fingerprint && fingerprint.length > 0) scope.setFingerprint(fingerprint)
    Sentry.captureException(error)
  })
}

export { Sentry }
