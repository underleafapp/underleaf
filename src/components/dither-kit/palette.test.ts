import { describe, it, expect } from "vitest"
import { rgb, seedOfColor, isDitherColor, PALETTE } from "./palette"

describe("palette", () => {
  it("rgb renders an rgba string", () => {
    expect(rgb([40, 210, 110])).toBe("rgba(40,210,110,1)")
    expect(rgb([40, 210, 110], 0.5, 0.5)).toBe("rgba(20,105,55,0.5)")
  })

  it("seedOfColor returns the configured seed", () => {
    expect(seedOfColor("green").fill).toEqual([40, 210, 110])
    expect(seedOfColor("grey")).toBe(PALETTE.grey)
  })

  it("isDitherColor validates color keys", () => {
    expect(isDitherColor("blue")).toBe(true)
    expect(isDitherColor("flurple")).toBe(false)
    expect(isDitherColor(42)).toBe(false)
    expect(isDitherColor(null)).toBe(false)
  })
})
