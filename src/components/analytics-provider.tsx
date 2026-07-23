import { useEffect, type ReactNode } from "react"
import { initAnalytics, capturePageView, startSessionRecording } from "@/lib/analytics"
import { useAuth } from "@/lib/auth"

export function AnalyticsProvider({ children }: { children: ReactNode }) {
  const { user, effectiveUserId } = useAuth()

  useEffect(() => {
    initAnalytics(effectiveUserId)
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
