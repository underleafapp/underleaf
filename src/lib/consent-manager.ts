import { isLocalMode, localTelemetry } from "./product-mode"

export function isAnalyticsOptedOut(): boolean {
  // In the app the CLI decides (`underleaf telemetry on|off`, DO_NOT_TRACK).
  if (isLocalMode()) return localTelemetry() === undefined
  try {
    return localStorage.getItem("underleaf:analytics-opt-out") === "true"
  } catch {
    return false
  }
}
