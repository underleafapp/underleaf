import { describe, it, expect, vi, afterEach } from "vitest"
import {
  BAYER, MAX_COLS, MAX_ROWS, BORDER_ALPHA, OFF_TIER,
  resample, backingSize, bloomLayerStyle, easeInOutCubic, easeOutCubic, clamp01,
  prefersReducedMotion,
} from "./dither-paint"

describe("resample", () => {
  it("returns exactly cols samples", () => {
    expect(resample([0.1, 0.9, 0.5], 10)).toHaveLength(10)
    expect(resample([], 4)).toHaveLength(4)
  })

  it("preserves the first and last source values", () => {
    const src = [0.2, 0.8, 0.4]
    const out = resample(src, 5)
    expect(out[0]).toBe(0.2)
    expect(out[out.length - 1]).toBe(0.4)
  })

  it("returns a constant output for an empty source", () => {
    const out = resample([], 4)
    expect(out.every((v) => v === 0)).toBe(true)
  })

  it("handles single-column and single-source edge cases", () => {
    expect(resample([0.7, 0.3], 1)).toEqual([0.7])
    expect(resample([0.5], 3)).toEqual([0.5, 0.5, 0.5])
    expect(resample([1], 0)).toEqual([])
  })
})

describe("backingSize", () => {
  it("clamps to the minimum cell count", () => {
    expect(backingSize(10, 10)).toEqual({ cols: 8, rows: 8 })
    expect(backingSize(0, 0)).toEqual({ cols: 8, rows: 8 })
  })

  it("clamps to the maximum cell count", () => {
    expect(backingSize(2000, 1000)).toEqual({ cols: MAX_COLS, rows: MAX_ROWS })
  })

  it("rounds to the nearest cell", () => {
    expect(backingSize(105, 55)).toEqual({ cols: 53, rows: 28 })
  })

  it("falls back to the minimum when given non-finite dimensions", () => {
    expect(backingSize(Number.NaN, Number.NaN)).toEqual({ cols: 8, rows: 8 })
    expect(backingSize(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY)).toEqual({ cols: 8, rows: 8 })
    expect(backingSize(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toEqual({ cols: 8, rows: 8 })
  })
})

describe("easing", () => {
  it("easeInOutCubic hits the endpoints and midpoint", () => {
    expect(easeInOutCubic(0)).toBe(0)
    expect(easeInOutCubic(0.5)).toBe(0.5)
    expect(easeInOutCubic(1)).toBe(1)
  })

  it("easeInOutCubic is monotonic over the unit interval", () => {
    for (let i = 0; i < 100; i++) {
      const a = easeInOutCubic(i / 100)
      const b = easeInOutCubic((i + 1) / 100)
      expect(b).toBeGreaterThanOrEqual(a)
    }
  })

  it("easeOutCubic hits the endpoints and is monotonic", () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    for (let i = 0; i < 100; i++) {
      const a = easeOutCubic(i / 100)
      const b = easeOutCubic((i + 1) / 100)
      expect(b).toBeGreaterThanOrEqual(a)
    }
  })
})

describe("clamp01", () => {
  it("clamps below zero and above one", () => {
    expect(clamp01(-1)).toBe(0)
    expect(clamp01(2)).toBe(1)
  })

  it("passes in-range values through", () => {
    expect(clamp01(0)).toBe(0)
    expect(clamp01(1)).toBe(1)
    expect(clamp01(0.4)).toBe(0.4)
  })
})

describe("bloomLayerStyle", () => {
  it("returns null when disabled or off", () => {
    expect(bloomLayerStyle("off", true)).toBeNull()
    expect(bloomLayerStyle("aura", false)).toBeNull()
    expect(bloomLayerStyle({ blur: 2, brightness: 1, opacity: 0.5 }, false)).toBeNull()
  })

  it("resolves preset names to their config", () => {
    const style = bloomLayerStyle("aura", true)
    expect(style).not.toBeNull()
    expect(style!.filter).toContain("blur(15px)")
    expect(style!.opacity).toBe(0.1)
    expect(style!.mixBlendMode).toBe("plus-lighter")
  })

  it("uses the input config directly with defaults", () => {
    const style = bloomLayerStyle({ blur: 2, brightness: 1.1, opacity: 0.5 }, true)
    expect(style!.filter).toBe("blur(2px) brightness(1.1) saturate(1)")
    expect(style!.opacity).toBe(0.5)
    expect(style!.mixBlendMode).toBe("plus-lighter")
  })

  it("honours a custom blend and saturation", () => {
    const style = bloomLayerStyle({ blur: 4, brightness: 2, opacity: 0.9, saturate: 3, blend: "screen" }, true)
    expect(style!.filter).toBe("blur(4px) brightness(2) saturate(3)")
    expect(style!.mixBlendMode).toBe("screen")
  })
})

describe("constants", () => {
  it("BAYER is a normalized 4x4 matrix", () => {
    expect(BAYER).toHaveLength(4)
    for (const row of BAYER) {
      expect(row).toHaveLength(4)
      for (const v of row) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(1)
      }
    }
  })

  it("border alpha and off tier are opacity values", () => {
    expect(BORDER_ALPHA).toBeGreaterThan(0)
    expect(BORDER_ALPHA).toBeLessThanOrEqual(1)
    expect(OFF_TIER).toBeGreaterThan(0)
    expect(OFF_TIER).toBeLessThan(1)
  })
})

describe("prefersReducedMotion", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("returns the matchMedia result", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })))
    expect(prefersReducedMotion()).toBe(true)
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
    expect(prefersReducedMotion()).toBe(false)
  })

  it("defaults to false when matchMedia is unavailable", () => {
    vi.stubGlobal("matchMedia", undefined)
    expect(prefersReducedMotion()).toBe(false)
  })
})
