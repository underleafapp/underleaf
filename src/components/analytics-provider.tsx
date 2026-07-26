import { useEffect, type ReactNode } from "react"
import { initAnalytics, capturePageView, startSessionRecording } from "@/lib/analytics"
import { setSentryUser } from "@/lib/sentry"
import { isAnalyticsOptedOut } from "@/lib/consent-manager"
import { useAuth } from "@/lib/auth"

export function AnalyticsProvider({ children }: { children: ReactNode }) {
  const { user, effectiveUserId } = useAuth()
  const canTrack = !isAnalyticsOptedOut()

  useEffect(() => {
    if (!canTrack) return
    initAnalytics(effectiveUserId)
    setSentryUser(effectiveUserId)
  }, [effectiveUserId, canTrack])

  useEffect(() => {
    if (!user || !canTrack) return
    initAnalytics(user.id)
  }, [user, canTrack])

  useEffect(() => {
    if (!canTrack) return
    capturePageView()
  }, [canTrack])

  useEffect(() => {
    if (!canTrack) return
    startSessionRecording()
  }, [canTrack])

  return <>{children}</>
}
