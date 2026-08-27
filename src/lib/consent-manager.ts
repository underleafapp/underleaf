const ANALYTICS_OPT_OUT_KEY = "underleaf:analytics-opt-out"
const NOTICE_DISMISSED_KEY = "underleaf:cookie-notice-dismissed"

export function isAnalyticsOptedOut(): boolean {
  try {
    return localStorage.getItem(ANALYTICS_OPT_OUT_KEY) === "true"
  } catch {
    return false
  }
}

export function setAnalyticsOptOut(optedOut: boolean): void {
  try {
    if (optedOut) {
      localStorage.setItem(ANALYTICS_OPT_OUT_KEY, "true")
    } else {
      localStorage.removeItem(ANALYTICS_OPT_OUT_KEY)
    }
  } catch {}
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("underleaf:analytics-consent"))
  }
}

export function isNoticeDismissed(): boolean {
  try {
    return localStorage.getItem(NOTICE_DISMISSED_KEY) === "true"
  } catch {
    return false
  }
}

export function dismissNotice(): void {
  try {
    localStorage.setItem(NOTICE_DISMISSED_KEY, "true")
  } catch {}
}
