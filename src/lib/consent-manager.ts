import { isLocalMode, localTelemetry } from "./product-mode"
import { readStorage } from "./storage"

export function isAnalyticsOptedOut(): boolean {
  // In the app the CLI decides (`underleaf telemetry on|off`, DO_NOT_TRACK).
  if (isLocalMode()) return localTelemetry() === undefined
  return readStorage("underleaf:analytics-opt-out") === "true"
}
