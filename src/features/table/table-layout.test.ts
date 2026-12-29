import { describe, expect, it } from "vitest"
import {
  TABLE_DEFAULT_COLUMN_WIDTH,
  isProseTable,
  calculateAdjacentColumnResize,
  calculateMarginResize,
  columnBoundaryOffset,
  equalTableColumnSizes,
  fitTableColumnSizes,
  isAutoTableLayout,
  resolveTableColumnSizes,
  shouldDeferTableColumnResize,
  tableColumnVariables,
  tableWidth,
  fitColumnsToWords,
} from "./table-layout"

it("uses compact insets only for comparable prose columns in simple tables", () => {
  const row = (...sizes: number[]) => ({ children: sizes.map(n => ({ colSpan: 1, value: "word ".repeat(n) })) })
  const header = row(1, 1, 1)
  const text = (cell: { value: string }) => cell.value
  expect(isProseTable([header, row(30, 16, 28), row(26, 14, 30)], text)).toBe(true)
  expect(isProseTable([header, row(30, 1, 28), row(26, 1, 30)], text)).toBe(false)
  expect(isProseTable([header, row(30, 16), row(26, 14, 30)], text)).toBe(false)
})

describe("table layout policy", () => {
  it("resolves persisted sizes and empty table defaults", () => {
    expect(resolveTableColumnSizes([80, 0, undefined], 3)).toEqual([80, TABLE_DEFAULT_COLUMN_WIDTH, TABLE_DEFAULT_COLUMN_WIDTH])
    expect(resolveTableColumnSizes([], 2)).toEqual([120, 120])
    expect(resolveTableColumnSizes([], -1)).toEqual([])
  })

  it("fills missing widths after a paste expands a sized table", () => {
    expect(resolveTableColumnSizes([80, 150], 3)).toEqual([80, 150, TABLE_DEFAULT_COLUMN_WIDTH])
  })

  it("fills the available width in the stored proportions", () => {
    expect(fitTableColumnSizes([100, 300], 600)).toEqual([150, 450])
    expect(fitTableColumnSizes([100, 300], 0)).toEqual([100, 300])
    expect(fitTableColumnSizes([0, 0], 600)).toEqual([0, 0])
  })

  it("treats a table without stored sizes as content-sized", () => {
    expect(isAutoTableLayout([])).toBe(true)
    expect(isAutoTableLayout([0, undefined, null])).toBe(true)
    expect(isAutoTableLayout([0, 120])).toBe(false)
  })

  it("splits a new table into equal columns", () => {
    expect(equalTableColumnSizes(3, 604)).toEqual([201, 201, 201])
    expect(equalTableColumnSizes(2, 0)).toEqual([TABLE_DEFAULT_COLUMN_WIDTH, TABLE_DEFAULT_COLUMN_WIDTH])
  })

  it("derives deterministic width and CSS variables without DOM access", () => {
    expect(tableWidth([80, 120], 8)).toBe(208)
    expect(tableColumnVariables([80, 120])).toEqual({
      "--table-col-0": "80px",
      "--table-col-1": "120px",
    })
    expect(columnBoundaryOffset(8, [80, 120, 100], 2, 50)).toBe(258)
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
})

describe("columns and their longest words", () => {
  it("leaves columns that already hold their words alone", () => {
    expect(fitColumnsToWords([100, 200], [60, 60], true)).toEqual([100, 200])
  })
  it("takes the room a word needs from the columns that have some, keeping the table's width", () => {
    expect(fitColumnsToWords([50, 100, 250], [80, 100, 100], false)).toEqual([80, 100, 220])
  })
  it("lets a table scroll when its words need more than it has, except on a page", () => {
    expect(fitColumnsToWords([50, 50], [80, 70], true)).toEqual([80, 70])
    expect(fitColumnsToWords([50, 50], [80, 70], false)).toEqual([50, 50])
  })
})
