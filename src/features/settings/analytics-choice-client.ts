import { isAnalyticsOptedOut, setAnalyticsOptOut } from "@/lib/consent-manager"
import { desktopApp } from "@/lib/desktop-app"
import { isLocalMode } from "@/lib/product-mode"

export interface AnalyticsChoice {
  enabled: boolean
  locked: boolean
  telemetry?: { installId: string; version: string }
}

function syncLocalTelemetryMarker(telemetry?: { installId: string; version: string }): void {
  if (typeof window === "undefined") return
  const marker = window.__UNDERLEAF_LOCAL__
  if (!marker || typeof marker !== "object") return
  if (telemetry) marker.telemetry = telemetry
  else delete marker.telemetry
  window.dispatchEvent(new Event("underleaf:analytics-consent"))
}

/** The usage-analytics choice kept by the desktop app (the same file `underleaf telemetry` writes). */
export async function readAnalyticsChoice(): Promise<AnalyticsChoice> {
  const bridge = desktopApp()?.telemetry
  if (bridge) return bridge.status()
  if (!isLocalMode()) return { enabled: !isAnalyticsOptedOut(), locked: false }
  throw new Error("Telemetry settings are only available inside the desktop app")
}

export async function saveAnalyticsChoice(enabled: boolean): Promise<AnalyticsChoice> {
  const bridge = desktopApp()?.telemetry
  if (bridge) {
    const next = await bridge.setEnabled(enabled)
    syncLocalTelemetryMarker(next.telemetry)
    return next
  }
  if (!isLocalMode()) {
    setAnalyticsOptOut(!enabled)
    return { enabled, locked: false }
  }
  throw new Error("Telemetry settings are only available inside the desktop app")
}
