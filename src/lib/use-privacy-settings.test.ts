import { describe, it, expect, beforeEach } from "vitest"
import { renderHook, act } from "@testing-library/react"
import { usePrivacySettings, isDraftSyncEnabled } from "./use-privacy-settings"

describe("usePrivacySettings", () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it("enables draft sync by default", () => {
    const { result } = renderHook(() => usePrivacySettings())
    expect(result.current.draftSync).toBe(true)
  })

  it("toggles draft sync", () => {
    const { result } = renderHook(() => usePrivacySettings())
    act(() => { result.current.setDraftSync(false) })
    expect(result.current.draftSync).toBe(false)
  })

  it("isDraftSyncEnabled returns true by default", () => {
    expect(isDraftSyncEnabled()).toBe(true)
  })

  it("isDraftSyncEnabled returns false after opting out", () => {
    localStorage.setItem("underleaf:privacy:draft-sync", "false")
    expect(isDraftSyncEnabled()).toBe(false)
  })
})
