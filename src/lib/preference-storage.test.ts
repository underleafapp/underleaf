import { describe, expect, it } from "vitest"
import {
  dismissNotice,
  isAnalyticsOptedOut,
  isNoticeDismissed,
  setAnalyticsOptOut,
} from "./consent-manager"
import { createFakeStoragePort } from "@/test/fake-storage-port"

describe("preference storage ports", () => {
  it("keeps consent state inside an injected local storage port", () => {
    const storage = createFakeStoragePort()

    expect(isAnalyticsOptedOut(storage)).toBe(false)
    setAnalyticsOptOut(true, storage)
    expect(isAnalyticsOptedOut(storage)).toBe(true)
    expect(storage.snapshot().get("underleaf:analytics-opt-out")).toBe("true")
    setAnalyticsOptOut(false, storage)
    expect(isAnalyticsOptedOut(storage)).toBe(false)

    dismissNotice(storage)
    expect(isNoticeDismissed(storage)).toBe(true)
  })
})
