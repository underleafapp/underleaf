import { describe, expect, it } from "vitest"
import { addCategory, cellNumber, parseCells, pasteCells, removeCategory } from "./chart-cells"
import { normalizeChartData } from "@underleaf/document-export/chart-model"

const chart = { labels: ["A", "B"], datasets: [{ label: "Sales", data: [1, 2] }] }

describe("chart cells", () => {
  it("reads cells copied from a spreadsheet and leaves plain text alone", () => {
    expect(parseCells("Jan\t10\r\nFeb\t20\r\n")).toEqual([["Jan", "10"], ["Feb", "20"]])
    expect(parseCells("Jan,10\nFeb,20")).toEqual([["Jan", "10"], ["Feb", "20"]])
    expect(parseCells("1,200\n3")).toEqual([["1,200"], ["3"]])
    expect(parseCells("just words")).toBeUndefined()
  })
  it("reads numbers as spreadsheets write them", () => {
    expect(cellNumber("$1,234.50")).toBe(1234.5)
    expect(cellNumber("(12)")).toBe(-12)
    expect(cellNumber("45%")).toBe(45)
    expect(cellNumber("n/a")).toBeUndefined()
  })
  it("takes series names from a header row and adds the rows and series it needs", () => {
    expect(pasteCells(chart, [["", "2025", "2026"], ["Q1", "5", "6"], ["Q2", "7", "8"], ["Q3", "9", "10"]], 0, -1)).toEqual({
      labels: ["Q1", "Q2", "Q3"],
      datasets: [{ label: "2025", data: [5, 7, 9] }, { label: "2026", data: [6, 8, 10] }],
    })
  })
  it("fills numbers from the cell pasted in, and skips what is not a number", () => {
    expect(pasteCells(chart, [["x"], ["9"]], 0, 0)).toEqual({ labels: ["A", "B"], datasets: [{ label: "Sales", data: [1, 9] }] })
  })
  it("keeps every series as long as the categories", () => {
    expect(addCategory(chart, "C")).toEqual({ labels: ["A", "B", "C"], datasets: [{ label: "Sales", data: [1, 2, 0] }] })
    expect(removeCategory(chart, 0)).toEqual({ labels: ["B"], datasets: [{ label: "Sales", data: [2] }] })
  })

  it("keeps an explicit scatter series empty when its last point is removed", () => {
    const scatter = {
      scatter: true,
      labels: ["1", "2"],
      datasets: [{ data: [4], points: [[1, 4]] }, { data: [5, 6], points: [[1, 5], [2, 6]] }],
    }
    const edited = removeCategory(scatter, 0)
    const model = normalizeChartData({ ...edited, chartType: "scatter" })
    expect(model.datasets.map((series) => series.points)).toEqual([[], [[2, 6]]])
  })
})
