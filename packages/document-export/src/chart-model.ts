import { normalizeColor } from "./color"

import { CHART_TYPES } from "@underleaf/document-core/schema"

export { CHART_TYPES }
/** Every chart kind the shared renderer draws. The node type stays `barchart` for stored documents. */
export type ChartType = (typeof CHART_TYPES)[number]

export interface ChartDataset {
  label?: string
  data: number[]
  color?: string
  [key: string]: unknown
}

export interface NormalizedChartDataset extends ChartDataset {
  /** Scatter points as [x, y]; empty for the other kinds. */
  points: Array<[number, number]>
}

export interface ChartModel {
  title: string
  chartType: ChartType
  labels: string[]
  datasets: NormalizedChartDataset[]
  invalidColorIndexes: number[]
  xAxisLabel: string
  yAxisLabel: string
  showValues: boolean
  showLegend: boolean
  showGrid: boolean
  beginAtZero: boolean
  barRadius: number
}

export function chartTypeOf(element: Record<string, unknown>): ChartType {
  const raw = element.chartType
  return typeof raw === "string" && (CHART_TYPES as readonly string[]).includes(raw) ? raw as ChartType : "bar"
}

function readPoints(value: unknown): Array<[number, number]> {
  if (!Array.isArray(value)) return []
  const points: Array<[number, number]> = []
  for (const entry of value) {
    const pair = Array.isArray(entry) ? entry : entry && typeof entry === "object" ? [(entry as { x?: unknown }).x, (entry as { y?: unknown }).y] : null
    const x = Number(pair?.[0])
    const y = Number(pair?.[1])
    if (pair && Number.isFinite(x) && Number.isFinite(y)) points.push([x, y])
  }
  return points
}

/** One normalized chart model is shared by the editor preview and PDF export. */
export function normalizeChartData(element: Record<string, unknown>): ChartModel {
  const labels = Array.isArray(element.labels) ? element.labels.map((label) => String(label ?? "")) : []
  const invalidColorIndexes: number[] = []
  const datasets = (Array.isArray(element.datasets) ? element.datasets : []).map((value, datasetIndex) => {
    const record = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
    const rawData = Array.isArray(record.data) ? record.data : []
    const color = normalizeColor(typeof record.color === "string" ? record.color : undefined)
    if (typeof record.color === "string" && !color) invalidColorIndexes.push(datasetIndex)
    const normalized: NormalizedChartDataset = {
      ...record,
      label: typeof record.label === "string" ? record.label : "Series",
      data: labels.map((_, index) => {
        const number = Number(rawData[index] ?? 0)
        return Number.isFinite(number) ? number : 0
      }),
      points: readPoints(record.points),
    }
    if (color) normalized.color = color
    return normalized
  })
  const chartType = chartTypeOf(element)
  // Scatter series without explicit points plot their values against the category index.
  if (chartType === "scatter") {
    for (const dataset of datasets) {
      if (!dataset.points.length) dataset.points = dataset.data.map((value, index) => [Number(labels[index]) || index + 1, value])
    }
  }
  const pie = chartType === "pie" || chartType === "donut"
  const rawRadius = element.barRadius ?? element.barRoundness
  const radius = typeof rawRadius === "number" && Number.isFinite(rawRadius) ? Math.max(0, Math.min(rawRadius, 20)) : 2
  const flag = (value: unknown, fallback: boolean) => typeof value === "boolean" ? value : fallback
  return {
    title: typeof element.title === "string" ? element.title : "",
    chartType,
    labels,
    datasets,
    invalidColorIndexes,
    xAxisLabel: typeof element.xAxisLabel === "string" ? element.xAxisLabel : "",
    yAxisLabel: typeof element.yAxisLabel === "string" ? element.yAxisLabel : "",
    showValues: flag(element.showValues ?? element.showValueLabels, pie),
    showLegend: flag(element.showLegend, datasets.length > 1),
    showGrid: flag(element.showGrid, true),
    beginAtZero: flag(element.beginAtZero, false),
    barRadius: radius,
  }
}

// Keep the original uppercase spelling for byte-compatible exports. CSS treats
// these values case-insensitively, so the editor and exporter still share the
// exact same fallback palette.
// A calm, distinct-hue default palette (indigo, teal, amber, rose, violet, sky, olive, slate).
// Themed documents pass their own palette.
export const DEFAULT_CHART_PALETTE: readonly string[] = ["#4f5bd5", "#14a38b", "#e8a23a", "#e0566f", "#8f6bd8", "#3ea5d4", "#8aaa3a", "#64748b"]

export function chartColor(dataset: ChartDataset, index: number, palette: readonly string[] = DEFAULT_CHART_PALETTE): string {
  return normalizeColor(dataset.color) ?? palette[index % palette.length]!
}

/** Normalize only user-authored text fields for inline-AI diff comparison. */
export function normalizeChartFields(data: Record<string, unknown>): Record<string, unknown> {
  const title = typeof data.title === "string" ? data.title.trim() : data.title
  const labels = Array.isArray(data.labels)
    ? data.labels.map((label) => (typeof label === "string" ? label.trim() : label))
    : data.labels
  const datasets = Array.isArray(data.datasets)
    ? data.datasets.map((dataset) => {
        if (typeof dataset !== "object" || dataset === null || Array.isArray(dataset)) return dataset
        const record = dataset as Record<string, unknown>
        return {
          ...record,
          label: typeof record.label === "string" ? record.label.trim() : record.label,
        }
      })
    : data.datasets
  return { title, labels, datasets }
}
