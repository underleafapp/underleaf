import { useEffect, useRef, type ReactNode } from "react"
import { useRouterState } from "@tanstack/react-router"
import {
  initAnalytics,
  identifyUser,
  capturePageView,
  capturePageLeave,
  startSessionRecording,
  stopSessionRecording,
} from "@/lib/analytics"
import { setSentryUser } from "@/lib/sentry"
import { isAnalyticsOptedOut } from "@/lib/consent-manager"
import { useAuth } from "@/lib/auth"

export function AnalyticsProvider({ children }: { children: ReactNode }) {
  const { effectiveUserId } = useAuth()
  const canTrack = !isAnalyticsOptedOut()
  const locationKey = useRouterState({
    select: (state) => state.location.href,
  })
  const initRef = useRef(false)
  const identifiedRef = useRef<string | null>(null)
  const lastTrackedLocationRef = useRef<string | null>(null)

  useEffect(() => {
    if (!canTrack || !effectiveUserId) return
    // posthog.init is not idempotent (it warns and ignores re-inits), and this
    // effect re-runs on every effectiveUserId/canTrack change — initialize
    // exactly once per provider mount.
    if (!initRef.current) {
      initAnalytics()
      initRef.current = true
    }
    if (identifiedRef.current !== effectiveUserId) {
      identifiedRef.current = effectiveUserId
      identifyUser(effectiveUserId)
      setSentryUser(effectiveUserId)
    }
  }, [canTrack, effectiveUserId])

  useEffect(() => {
    if (!canTrack) return
    startSessionRecording()
    return () => stopSessionRecording()
  }, [canTrack])

  // Capture $pageview once per route actually viewed under consent, and fire
  // $pageleave for the route being left. Re-capturing the page the user is
  // already on (e.g. after toggling consent back on) would inflate counts.
  useEffect(() => {
    if (!canTrack) return
    if (lastTrackedLocationRef.current !== null && lastTrackedLocationRef.current !== locationKey) {
      capturePageLeave(lastTrackedLocationRef.current)
    }
    if (lastTrackedLocationRef.current !== locationKey) {
      lastTrackedLocationRef.current = locationKey
      capturePageView()
    }
  }, [locationKey, canTrack])

  return <>{children}</>
}
