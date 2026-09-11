import { describe, expect, it } from "vitest"
import {
  clampPdfScale,
  roundPdfScale,
  scaleFromPinch,
  scaleFromWheel,
} from "./zoom-controller"

describe("PDF zoom controller", () => {
  it("clamps and rounds scales to the viewer bounds", () => {
    expect(clampPdfScale(0)).toBe(0.25)
    expect(roundPdfScale(1.236)).toBe(1.24)
    expect(clampPdfScale(10)).toBe(5)
  })

  it("maps wheel direction to a stable zoom step", () => {
    expect(scaleFromWheel(1, -1)).toBe(1.03)
    expect(scaleFromWheel(1, 1)).toBe(0.97)
    expect(scaleFromWheel(5, -1)).toBe(5)
  })

  it("scales pinch gestures by their distance ratio", () => {
    expect(scaleFromPinch(1, 100, 150)).toBe(1.5)
    expect(scaleFromPinch(2, 100, 25)).toBe(0.5)
    expect(scaleFromPinch(2, 0, 25)).toBe(2)
  })
})
