import { useEffect, type ReactNode } from "react"
import { initAnalytics, capturePageView, startSessionRecording } from "@/lib/analytics"
import { setSentryUser } from "@/lib/sentry"
import { useAuth } from "@/lib/auth"

export function AnalyticsProvider({ children }: { children: ReactNode }) {
  const { user, effectiveUserId } = useAuth()

  useEffect(() => {
    initAnalytics(effectiveUserId)
    setSentryUser(effectiveUserId)
  }, [effectiveUserId])

  useEffect(() => {
    if (!user) return
    initAnalytics(user.id)
  }, [user])

  useEffect(() => {
    capturePageView()
  }, [])

  useEffect(() => {
    startSessionRecording()
  }, [])

  return <>{children}</>
}
