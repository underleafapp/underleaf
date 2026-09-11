import { normalizeColor } from "./templates/escape-typst"

export interface ChartDataset {
  label?: string
  data: number[]
  color?: string
  [key: string]: unknown
}

export interface ChartModel {
  title: string
  labels: string[]
  datasets: ChartDataset[]
  invalidColorIndexes: number[]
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
    const normalized: ChartDataset = {
      ...record,
      label: typeof record.label === "string" ? record.label : "Series",
      data: labels.map((_, index) => {
        const number = Number(rawData[index] ?? 0)
        return Number.isFinite(number) ? number : 0
      }),
    }
    if (color) normalized.color = color
    return normalized
  })
  return {
    title: typeof element.title === "string" ? element.title : "",
    labels,
    datasets,
    invalidColorIndexes,
  }
}

// Keep the original Typst spelling for byte-compatible exports. CSS treats
// these values case-insensitively, so the editor and exporter still share the
// exact same fallback palette.
const CHART_COLORS = ["#3B82F6", "#EF4444", "#22C55E", "#EAB308", "#A855F7", "#F97316", "#EC4899", "#14B8A6"]

export function chartColor(dataset: ChartDataset, index: number): string {
  return normalizeColor(dataset.color) ?? CHART_COLORS[index % CHART_COLORS.length]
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
