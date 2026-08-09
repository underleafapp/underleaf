import { useEffect, useRef, type ReactNode } from "react"
import { useRouterState } from "@tanstack/react-router"
import {
  initAnalytics,
  identifyUser,
  capturePageView,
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
  const identifiedRef = useRef<string | null>(null)
  const pageViewRef = useRef<{ locationKey: string; tracked: boolean }>({ locationKey: "", tracked: false })

  useEffect(() => {
    if (!canTrack || !effectiveUserId) return
    initAnalytics()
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

  useEffect(() => {
    const previous = pageViewRef.current
    const shouldCapture = canTrack && (previous.locationKey !== locationKey || !previous.tracked)
    pageViewRef.current = { locationKey, tracked: canTrack }
    if (shouldCapture) capturePageView()
  }, [locationKey, canTrack])

  return <>{children}</>
}
