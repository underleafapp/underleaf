import { useEffect, useRef, type ReactNode } from "react"
import { useRouterState } from "@tanstack/react-router"
import { initAnalytics, capturePageView, capturePageLeave, setAnalyticsCapturing } from "@/lib/analytics"
import { desktopApp } from "@/lib/desktop-app"
import { isAnalyticsOptedOut } from "@/lib/consent-manager"
import { isLocalMode, localTelemetry } from "@/lib/product-mode"

/**
 * Anonymous page analytics. In the app the install id comes from the CLI,
 * so one computer counts once however many ports the editor runs on.
 */
export function AnalyticsProvider({ children }: { children: ReactNode }) {
  const canTrack = !isAnalyticsOptedOut()
  const locationKey = useRouterState({ select: (state) => state.location.pathname.replace(/\/live\/[^/]+/, "/live/:session") })
  const initRef = useRef(false)
  const lastTrackedLocationRef = useRef<string | null>(null)

  useEffect(() => {
    if (!canTrack) return
    if (!initRef.current) {
      const telemetry = localTelemetry()
      initAnalytics(telemetry
        ? { distinctId: telemetry.installId, properties: { surface: "app", app_version: telemetry.version } }
        : { properties: { surface: isLocalMode() ? "app" : "web" } })
      initRef.current = true
    }
    if (lastTrackedLocationRef.current === locationKey) return
    if (lastTrackedLocationRef.current !== null) capturePageLeave(lastTrackedLocationRef.current)
    lastTrackedLocationRef.current = locationKey
    capturePageView()
  }, [locationKey, canTrack])

  // Switching analytics off in Settings stops every open window at once.
  useEffect(() => desktopApp()?.analytics?.onChange?.(({ enabled }) => { if (!enabled) setAnalyticsCapturing(false) }), [])

  return <>{children}</>
}
