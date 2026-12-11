import { describe, it, expect, vi, beforeEach } from "vitest"
import { staleReloadGuard } from "@/lib/stale-bundle-guard"

const getItemMock = vi.fn<(key: string) => string | null>()
const setItemMock = vi.fn<(key: string, value: string) => void>()

Object.defineProperty(window, "sessionStorage", {
  value: {
    getItem: getItemMock,
    setItem: setItemMock,
    removeItem: vi.fn(),
    clear: vi.fn(),
    key: vi.fn(),
    get length() { return 0 },
  },
  configurable: true,
})

describe("staleReloadGuard", () => {
  beforeEach(() => {
    getItemMock.mockReset().mockReturnValue(null)
    setItemMock.mockReset()
  })

  it("sets the guard and returns true on first invocation", () => {
    expect(staleReloadGuard()).toBe(true)
    expect(getItemMock).toHaveBeenCalledWith("underleaf_stale_reload")
    expect(setItemMock).toHaveBeenCalledWith("underleaf_stale_reload", "1")
  })

  it("returns false when the guard is already set", () => {
    getItemMock.mockReturnValue("1")
    expect(staleReloadGuard()).toBe(false)
    expect(setItemMock).not.toHaveBeenCalled()
  })

  it("returns false without throwing when storage is unavailable on read", () => {
    getItemMock.mockImplementation(() => { throw new Error("storage blocked") })
    expect(staleReloadGuard()).toBe(false)
    expect(setItemMock).not.toHaveBeenCalled()
  })

  it("returns false without throwing when storage is unavailable on write", () => {
    setItemMock.mockImplementation(() => { throw new Error("storage blocked") })
    expect(staleReloadGuard()).toBe(false)
    expect(getItemMock).toHaveBeenCalled()
  })
})
