import { describe, it, expect, beforeEach } from "vitest"
import { isDesktop } from "./desktop-env"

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
