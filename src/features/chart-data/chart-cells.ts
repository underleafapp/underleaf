/** The chart data sheet's edits, apart from the page: one row for each category, one column for each series. */

import type { ChartDataset } from "@underleaf/document-export/chart-model"

export interface ChartCells {
  labels: string[]
  datasets: ChartDataset[]
  scatter?: boolean
}

/** Cells copied from Excel, Numbers or Google Sheets (tabs), or from a CSV file. Nothing for plain text, which is typed as it is. */
export function parseCells(text: string): string[][] | undefined {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n")
  if (lines.some((line) => line.includes("\t"))) return lines.map((line) => line.split("\t").map((cell) => cell.trim()))
  if (lines.length < 2) return undefined
  // "1,200" on every line is a column of thousands, not two columns.
  if (lines.every((line) => /^\s*[+-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?\s*$/.test(line))) return lines.map((line) => [line.trim()])
  const byComma = lines.map((line) => line.split(",").map((cell) => cell.trim()))
  // Commas in every line and the same number of them: a CSV. Otherwise the lines are one column.
  const even = byComma[0]!.length > 1 && byComma.every((row) => row.length === byComma[0]!.length)
  return even ? byComma : lines.map((line) => [line.trim()])
}

/** A number as a spreadsheet writes it: thousands separators, a currency sign, a percent sign, (12) for -12. */
export function cellNumber(cell: string): number | undefined {
  const negative = /^\(.*\)$/.test(cell)
  const plain = cell.replace(/[()%$€£¥₹\s\u00a0]/g, "").replace(/,(?=\d{3}(?:\D|$))/g, "")
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(plain)) return undefined
  const value = Number(plain)
  return Number.isFinite(value) ? (negative ? -value : value) : undefined
}

export function writeChartValue(series: ChartDataset, labels: string[], row: number, value: number, scatter?: boolean): void {
  const points = series.points
  if (scatter && Array.isArray(points)) {
    // Explicit series have their own x coordinates; editing a y cell must not move them.
    if (row > points.length) return
    const label = labels[row]?.trim()
    const category = label ? Number(label) : NaN
    const x = points[row]?.[0] ?? (Number.isFinite(category) ? category : row + 1)
    points[row] = [x, value]
  }
  series.data[row] = value
}

/**
 * Puts pasted cells into the sheet with their first cell at `row` and `column`: row -1 is the series names and
 * column -1 the categories. Rows and series that do not exist yet are added. A cell that is not a number leaves the
 * number it lands on alone.
 */
export function pasteCells(chart: ChartCells, cells: string[][], row: number, column: number): ChartCells {
  // A block that starts with a row of names, pasted into the first row or category, brings its own series names.
  const headed = row === 0 && column === -1 && cells.length > 1 && cells[0]!.length > 1
    && (cells[0]![0] === "" || cells[0]!.slice(1).every((cell) => cellNumber(cell) === undefined))
    && cells[1]!.slice(1).some((cell) => cellNumber(cell) !== undefined)
  const top = headed ? -1 : row
  const rows = Math.max(chart.labels.length, top + cells.length)
  const columns = Math.max(chart.datasets.length, column + Math.max(...cells.map((line) => line.length)))
  const labels = Array.from({ length: rows }, (_, index) => chart.labels[index] ?? `Category ${index + 1}`)
  const datasets = Array.from({ length: columns }, (_, index) => {
    const known = chart.datasets[index]
    const points = Array.isArray(known?.points) ? { points: [...known.points] } : {}
    return { ...known, ...points, label: known?.label ?? `Series ${index + 1}`, data: Array.from({ length: rows }, (_, at) => known?.data[at] ?? 0) }
  })
  cells.forEach((line, lineIndex) => line.forEach((cell, cellIndex) => {
    const atRow = top + lineIndex
    const atColumn = column + cellIndex
    if (atRow < 0 && atColumn < 0) return
    if (atRow < 0) { if (cell) datasets[atColumn]!.label = cell }
    else if (atColumn < 0) { if (cell) labels[atRow] = cell }
    else {
      const value = cellNumber(cell)
      if (value !== undefined) writeChartValue(datasets[atColumn]!, labels, atRow, value, chart.scatter)
    }
  }))
  return { labels, datasets }
}

export function addCategory({ labels, datasets }: ChartCells, label = `Category ${labels.length + 1}`): ChartCells {
  return { labels: [...labels, label], datasets: datasets.map((series) => ({ ...series, data: [...series.data, 0] })) }
}

export function removeCategory({ labels, datasets, scatter }: ChartCells, at: number): ChartCells {
  return {
    labels: labels.filter((_, index) => index !== at),
    datasets: datasets.map((series) => ({
      ...series,
      data: series.data.filter((_, index) => index !== at),
      ...(scatter && Array.isArray(series.points) ? { points: series.points.filter((_, index) => index !== at) } : {}),
    })),
  }
}
