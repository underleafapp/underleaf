import * as Sentry from "@sentry/react"
import { isAnalyticsOptedOut } from "@/lib/consent-manager"

const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN
const APP_ENV = import.meta.env.VITE_APP_ENV || "development"
const APP_VERSION = "1.0.0"

export function initSentry() {
  // Crash reports follow the analytics choice (`underleaf telemetry` in the app).
  if (!SENTRY_DSN || isAnalyticsOptedOut()) return

  Sentry.init({
    dsn: SENTRY_DSN,
    environment: APP_ENV,
    release: `underleaf@${APP_VERSION}`,
    tracesSampleRate: APP_ENV === "production" ? 0.1 : 1.0,
    // Replay/rrweb is intentionally opt-in. Loading it for every production
    // session adds a large startup/runtime tax and can capture sensitive
    // document content; enable it only through a dedicated diagnostic build.
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    integrations: APP_ENV === "production"
      ? [Sentry.browserTracingIntegration()]
      : [],
  })
}

export function setSentryUser(userId: string | null) {
  if (!SENTRY_DSN) return
  if (userId) {
    Sentry.setUser({ id: userId })
  } else {
    Sentry.setUser(null)
  }
}

export function captureSentryException(error: Error, context?: Record<string, unknown>, fingerprint?: string[]) {
  if (!SENTRY_DSN) return
  Sentry.withScope((scope) => {
    if (context) scope.setExtras(context)
    if (fingerprint && fingerprint.length > 0) scope.setFingerprint(fingerprint)
    Sentry.captureException(error)
  })
}

export { Sentry }
