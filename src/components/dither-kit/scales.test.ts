import { describe, it, expect } from "vitest"
import {
  computeBands,
  buildXScale,
  buildBandScale,
  indexAtBand,
  buildYScale,
  nearestIndex,
} from "./scales"

describe("computeBands", () => {
  it("default stacking gives each series a zero baseline and tracks min/max", () => {
    const { bands, max, min } = computeBands(
      [{ a: 5, b: 3 }, { a: -2, b: 4 }],
      ["a", "b"],
      "default",
    )
    expect(bands.a).toEqual([[0, 5], [0, -2]])
    expect(bands.b).toEqual([[0, 3], [0, 4]])
    expect(max).toBe(5)
    expect(min).toBe(-2)
  })

  it("falls back to a unit span for empty/all-zero data", () => {
    const { bands, max, min } = computeBands([{ a: 0, b: 0 }], ["a", "b"], "default")
    expect(bands.a).toEqual([[0, 0]])
    expect(max).toBe(1)
    expect(min).toBe(0)
  })

  it("treats non-numeric values as zero", () => {
    const { bands } = computeBands([{ a: "x", b: null }, { a: 2 }], ["a"], "default")
    expect(bands.a[0][1]).toBe(0)
    expect(bands.a[1][1]).toBe(2)
  })

  it("stacked layout piles series on top of each other", () => {
    const { bands, max, min } = computeBands(
      [{ a: 1, b: 2 }, { a: 3, b: 1 }],
      ["a", "b"],
      "stacked",
    )
    expect(bands.a[0]).toEqual([0, 1])
    expect(bands.a[1]).toEqual([0, 3])
    expect(bands.b[0][0]).toBeCloseTo(1)
    expect(bands.b[0][1]).toBeCloseTo(3)
    expect(bands.b[1][0]).toBeCloseTo(3)
    expect(bands.b[1][1]).toBeCloseTo(4)
    expect(max).toBe(4)
    expect(min).toBe(0)
  })

  it("percent layout normalizes each row to [0,1]", () => {
    const { bands, max } = computeBands(
      [{ a: 1, b: 2 }, { a: 3, b: 1 }],
      ["a", "b"],
      "percent",
    )
    expect(bands.a[0][1]).toBeCloseTo(1 / 3)
    expect(bands.b[0][1]).toBeCloseTo(1)
    expect(bands.a[1][1]).toBeCloseTo(3 / 4)
    expect(max).toBeCloseTo(1)
  })
})

describe("buildXScale", () => {
  it("evenly spreads indices across the plot width", () => {
    const scale = buildXScale(3, 100)
    expect(scale(0)).toBe(0)
    expect(scale(1)).toBe(50)
    expect(scale(2)).toBe(100)
  })
})

describe("buildBandScale", () => {
  it("creates a banded scale within the plot width", () => {
    const scale = buildBandScale(3, 100)
    expect(scale.bandwidth()).toBeGreaterThan(0)
    expect(scale(0)).toBeGreaterThanOrEqual(0)
    expect(scale(2)!).toBeLessThanOrEqual(100)
  })
})

describe("indexAtBand", () => {
  it("maps pixel offset to band index", () => {
    expect(indexAtBand(0, 3, 100)).toBe(0)
    expect(indexAtBand(50, 3, 100)).toBe(1)
    expect(indexAtBand(99, 3, 100)).toBe(2)
    expect(indexAtBand(-5, 3, 100)).toBe(0)
    expect(indexAtBand(999, 3, 100)).toBe(2)
    expect(indexAtBand(10, 0, 100)).toBe(0)
  })
})

describe("buildYScale", () => {
  it("includes zero in the domain and maps values to pixels", () => {
    const scale = buildYScale(0, 10, 100)
    expect(scale(0)).toBeCloseTo(100)
    expect(scale(10)).toBeCloseTo(0)
  })

  it("supports divergent (negative) domains", () => {
    const scale = buildYScale(-5, 5, 100)
    expect(scale(0)).toBeGreaterThan(0)
    expect(scale(5)).toBeLessThan(scale(0))
    expect(scale(-5)).toBeGreaterThan(scale(0))
  })

  it("guards a degenerate zero domain", () => {
    const scale = buildYScale(0, 0, 100)
    const hi = scale.domain()[1]
    expect(hi).toBeGreaterThan(0)
  })
})

describe("nearestIndex", () => {
  it("returns the closest row index for a pixel offset", () => {
    expect(nearestIndex(0, 5, 100)).toBe(0)
    expect(nearestIndex(50, 5, 100)).toBe(2)
    expect(nearestIndex(100, 5, 100)).toBe(4)
    expect(nearestIndex(10, 1, 100)).toBe(0)
    expect(nearestIndex(10, 0, 100)).toBe(0)
  })
})
