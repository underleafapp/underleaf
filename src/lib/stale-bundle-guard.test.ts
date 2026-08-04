import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { staleReloadGuard } from "./stale-bundle-guard"

const STALE_RELOAD_KEY = "underleaf_stale_reload"

// jsdom's sessionStorage isn't an instance of the global `Storage` (separate
// realm), so `vi.spyOn(Storage.prototype, ...)` would silently no-op. Hook the
// prototype sessionStorage actually uses instead.
function spyOnSessionStorage(method: "getItem" | "setItem", implementation: () => never) {
  const proto = Object.getPrototypeOf(sessionStorage)
  return vi.spyOn(proto, method).mockImplementation(implementation)
}

describe("staleReloadGuard", () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("returns true on first invocation and marks the guard", () => {
    expect(staleReloadGuard()).toBe(true)
    expect(sessionStorage.getItem(STALE_RELOAD_KEY)).toBe("1")
  })

  it("returns false once the guard is already set", () => {
    staleReloadGuard()
    expect(staleReloadGuard()).toBe(false)
  })

  it("returns false when storage is unavailable instead of throwing", () => {
    spyOnSessionStorage("getItem", () => {
      throw new DOMException("Storage access denied", "SecurityError")
    })
    expect(staleReloadGuard()).toBe(false)
  })

  it("returns false when the setItem call fails after a successful read", () => {
    spyOnSessionStorage("setItem", () => {
      throw new DOMException("Storage quota exceeded", "QuotaExceededError")
    })
    expect(staleReloadGuard()).toBe(false)
  })
})
