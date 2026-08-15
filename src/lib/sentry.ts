import * as Sentry from "@sentry/react"

const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN
const APP_ENV = import.meta.env.VITE_APP_ENV || "development"
const APP_VERSION = "1.0.0"

export function initSentry() {
  if (!SENTRY_DSN) return

  Sentry.init({
    dsn: SENTRY_DSN,
    environment: APP_ENV,
    release: `underleaf@${APP_VERSION}`,
    tracesSampleRate: APP_ENV === "production" ? 0.1 : 1.0,
    replaysSessionSampleRate: APP_ENV === "production" ? 0.1 : 0,
    replaysOnErrorSampleRate: 1.0,
    integrations: APP_ENV === "production"
      ? [Sentry.browserTracingIntegration(), Sentry.replayIntegration()]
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
