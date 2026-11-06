import { isLocalMode } from "./product-mode"
import { createStoragePort, type StoragePort } from "./browser-ports"

const ANALYTICS_OPT_OUT_KEY = "underleaf:analytics-opt-out"
const NOTICE_DISMISSED_KEY = "underleaf:cookie-notice-dismissed"

function consentStorage(storage?: StoragePort): StoragePort {
  return storage ?? createStoragePort()
}

export function isAnalyticsOptedOut(storage?: StoragePort): boolean {
  // The local editor never sends analytics: nothing leaves the machine.
  if (isLocalMode()) return true
  try {
    return consentStorage(storage).getItem(ANALYTICS_OPT_OUT_KEY) === "true"
  } catch {
    return false
  }
}

export function setAnalyticsOptOut(optedOut: boolean, storage?: StoragePort): void {
  try {
    const target = consentStorage(storage)
    if (optedOut) {
      target.setItem(ANALYTICS_OPT_OUT_KEY, "true")
    } else {
      target.removeItem(ANALYTICS_OPT_OUT_KEY)
    }
  } catch {}
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("underleaf:analytics-consent"))
  }
}

export function isNoticeDismissed(storage?: StoragePort): boolean {
  try {
    return consentStorage(storage).getItem(NOTICE_DISMISSED_KEY) === "true"
  } catch {
    return false
  }
}

export function dismissNotice(storage?: StoragePort): void {
  try {
    consentStorage(storage).setItem(NOTICE_DISMISSED_KEY, "true")
  } catch {}
}
