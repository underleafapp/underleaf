import { describe, it, expect } from "vitest"
import {
  pieSlices,
  sliceAtAngle,
  radarAxes,
  axisAtAngle,
  polarX,
  polarY,
  pointInPolygon,
  distToPolygonEdge,
} from "./polar"

const TAU = Math.PI * 2
const TOP = -Math.PI / 2

describe("pieSlices", () => {
  it("splits the full circle proportionally and starts at the top", () => {
    const slices = pieSlices([{ n: "a", v: 1 }, { n: "b", v: 3 }], "v", "n")
    expect(slices).toHaveLength(2)
    expect(slices[0].name).toBe("a")
    expect(slices[0].start).toBeCloseTo(TOP)
    expect(slices[0].end).toBeCloseTo(TOP + TAU / 4)
    expect(slices[1].start).toBeCloseTo(slices[0].end)
    expect(slices[1].end).toBeCloseTo(TOP + TAU)
  })

  it("clamps negative values to zero", () => {
    const slices = pieSlices([{ n: "a", v: -5 }, { n: "b", v: 5 }], "v", "n")
    expect(slices[0].value).toBe(0)
    expect(slices[1].end).toBeCloseTo(TOP + TAU)
  })

  it("handles empty data without dividing by zero", () => {
    expect(pieSlices([], "v", "n")).toEqual([])
  })
})

describe("sliceAtAngle", () => {
  const slices = pieSlices([{ n: "a", v: 1 }, { n: "b", v: 1 }], "v", "n")

  it("resolves angles to the correct slice", () => {
    expect(sliceAtAngle(slices, TOP)).toBe(0)
    expect(sliceAtAngle(slices, TOP + TAU / 2)).toBe(1)
  })

  it("normalizes out-of-range angles", () => {
    expect(sliceAtAngle(slices, TOP + TAU + Math.PI)).toBe(1)
  })
})

describe("radarAxes", () => {
  it("places one evenly spaced spoke per row", () => {
    const axes = radarAxes([{ n: "x" }, { n: "y" }], "n")
    expect(axes).toHaveLength(2)
    expect(axes[0].label).toBe("x")
    expect(axes[0].angle).toBeCloseTo(TOP)
    expect(axes[1].angle).toBeCloseTo(TOP + Math.PI)
  })
})

describe("axisAtAngle", () => {
  const axes = radarAxes([{ n: "x" }, { n: "y" }], "n")
  it("returns the nearest spoke index", () => {
    expect(axisAtAngle(axes, TOP)).toBe(0)
    expect(axisAtAngle(axes, TOP + Math.PI)).toBe(1)
  })
})

describe("polarX / polarY", () => {
  it("converts polar to cartesian coordinates", () => {
    expect(polarX(100, 50, 0)).toBeCloseTo(150)
    expect(polarY(100, 50, 0)).toBeCloseTo(100)
    expect(polarX(100, 50, Math.PI)).toBeCloseTo(50)
    expect(polarY(100, 50, Math.PI)).toBeCloseTo(100)
  })
})

describe("pointInPolygon", () => {
  const triangle = [0, 0, 10, 0, 5, 10]
  it("detects interior and exterior points (even-odd)", () => {
    expect(pointInPolygon(5, 3, triangle)).toBe(true)
    expect(pointInPolygon(20, 20, triangle)).toBe(false)
    expect(pointInPolygon(-5, -5, triangle)).toBe(false)
  })
})

describe("distToPolygonEdge", () => {
  const square = [0, 0, 10, 0, 10, 10, 0, 10]
  it("measures distance to the nearest edge", () => {
    expect(distToPolygonEdge(5, 5, square)).toBeCloseTo(5)
    expect(distToPolygonEdge(0, 5, square)).toBeLessThan(0.5)
  })
})
