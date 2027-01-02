import { describe, expect, it } from "vitest"
import { tableColumnFractions } from "@underleaf/document-export/table-widths"
import {
  calculateAdjacentColumnResize,
  calculateMarginResize,
  fitColumnWidths,
  shouldDeferTableColumnResize,
} from "./table-layout"

describe("table layout policy", () => {
  it("fills missing widths after a paste expands a sized table", () => {
    expect(tableColumnFractions([100, 180], 3)).toEqual([0.25, 0.45, 0.3])
  })

  it("scales the stored proportions and ignores widths beyond the current grid", () => {
    expect(tableColumnFractions([100, 300, 160], 2)).toEqual([0.25, 0.75])
  })

  it("treats a table without stored sizes as content-sized", () => {
    expect(tableColumnFractions([], 2)).toEqual([])
    expect(tableColumnFractions([0, undefined, null], 3)).toEqual([])
  })

  it("defers expensive column previews only above the cell threshold", () => {
    expect(shouldDeferTableColumnResize(20, 60)).toBe(false)
    expect(shouldDeferTableColumnResize(21, 58)).toBe(true)
  })

  it("leaves two columns that are together narrower than two minimums as they are", () => {
    expect(calculateAdjacentColumnResize({ currentInitial: 30, nextInitial: 30, delta: 10, minColumnWidth: 40 }))
      .toEqual({ currentWidth: 30, nextWidth: 30 })
  })

  it("keeps adjacent columns within the minimum width", () => {
    expect(calculateAdjacentColumnResize({
      currentInitial: 120,
      nextInitial: 100,
      delta: 60,
      minColumnWidth: 40,
    })).toEqual({ currentWidth: 180, nextWidth: 40 })
    expect(calculateAdjacentColumnResize({
      currentInitial: 120,
      nextInitial: 100,
      delta: -200,
      minColumnWidth: 40,
    })).toEqual({ currentWidth: 40, nextWidth: 180 })
  })

  it("preserves total width while moving the leading margin boundary", () => {
    expect(calculateMarginResize({
      initialColumnWidth: 120,
      initialMarginLeft: 20,
      delta: 30,
      minColumnWidth: 80,
    })).toEqual({ marginLeft: 50, columnWidth: 90 })
  })
  it("does not jump when a track already starts narrower than the drag minimum", () => {
    expect(calculateAdjacentColumnResize({ currentInitial: 30, nextInitial: 100, delta: 3, minColumnWidth: 48 }))
      .toEqual({ currentWidth: 33, nextWidth: 97 })
    expect(calculateMarginResize({ initialColumnWidth: 30, initialMarginLeft: 10, delta: 8, minColumnWidth: 48 }))
      .toEqual({ marginLeft: 10, columnWidth: 30 })
  })

  it("widens narrow columns for whole words without changing total width", () => {
    const fitted = fitColumnWidths([40, 40, 400, 120], [80, 120, 60, 40])
    expect(fitted[0]).toBe(80)
    expect(fitted[1]).toBe(120)
    expect(fitted.reduce((sum, width) => sum + width, 0)).toBeCloseTo(600)
    expect(fitColumnWidths([150, 250], [40, 60])).toEqual([150, 250])
  })
})
