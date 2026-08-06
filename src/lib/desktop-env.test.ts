import { describe, it, expect, beforeEach } from "vitest"
import { isDesktop, isMacOS } from "./desktop-env"

beforeEach(() => {
  delete (window as any).underleafDesktop
})

describe("isDesktop", () => {
  it("returns false when underleafDesktop is not defined", () => {
    expect(isDesktop()).toBe(false)
  })

  it("returns true when underleafDesktop exists on window", () => {
    ;(window as any).underleafDesktop = {}
    expect(isDesktop()).toBe(true)
  })
})

describe("isMacOS", () => {
  it("returns false when underleafDesktop is not defined", () => {
    expect(isMacOS()).toBe(false)
  })

  it("returns true when the desktop platform is darwin", () => {
    ;(window as any).underleafDesktop = { platform: "darwin" }
    expect(isMacOS()).toBe(true)
  })

  it("returns false on other desktop platforms", () => {
    ;(window as any).underleafDesktop = { platform: "win32" }
    expect(isMacOS()).toBe(false)
    ;(window as any).underleafDesktop = { platform: "linux" }
    expect(isMacOS()).toBe(false)
  })

  it("returns false when the desktop bridge exposes no platform", () => {
    ;(window as any).underleafDesktop = {}
    expect(isMacOS()).toBe(false)
  })
})
