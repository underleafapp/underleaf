import { CHART_TYPES, chartColor, normalizeChartData, type ChartModel, type ChartType } from "./chart-model"

/**
 * The one chart renderer. The editor preview, the PDF (the print view embeds the SVG)
 * and the DOCX/HTML raster all draw from this output, so a chart looks the
 * same on every surface and a new chart kind only has to be written once.
 */

export const CHART_VIEWBOX = { width: 640, height: 380 } as const

export interface ChartSvgOptions {
  /** CSS font family for every label. */
  fontFamily?: string
}

export interface ChartSvgResult {
  svg: string
  width: number
  height: number
  /** A one-line text alternative listing every value. */
  description: string
}

const INK = "#1f2937"
const MUTED = "#6b7280"
const GRID = "#e5e7eb"
const AXIS = "#9ca3af"

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&apos;" })[char] ?? char)
    // XML 1.0 forbids most control characters, even escaped.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
}

const n = (value: number): string => {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? "0" : String(rounded)
}

/** Short, human tick labels: 1200 → 1,200; 25000 → 25k; 0.125 → 0.13. */
export function formatChartNumber(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1e9) return `${trim(value / 1e9)}B`
  if (abs >= 1e6) return `${trim(value / 1e6)}M`
  if (abs >= 1e4) return `${trim(value / 1e3)}k`
  if (Number.isInteger(value)) return value.toLocaleString("en-US")
  return trim(value)
}

function trim(value: number): string {
  return String(Math.round(value * 100) / 100)
}

/** Nice axis bounds and ticks that include zero for bar/area charts. */
export function niceScale(minimum: number, maximum: number, includeZero: boolean, targetTicks = 5): { min: number; max: number; ticks: number[] } {
  let low = includeZero ? Math.min(0, minimum) : minimum
  let high = includeZero ? Math.max(0, maximum) : maximum
  if (!Number.isFinite(low) || !Number.isFinite(high)) { low = 0; high = 1 }
  if (low === high) { high = low + (low === 0 ? 1 : Math.abs(low) * 0.5); if (!includeZero) low -= high - low }
  const rough = (high - low) / Math.max(1, targetTicks)
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const residual = rough / magnitude
  const step = (residual > 5 ? 10 : residual > 2 ? 5 : residual > 1 ? 2 : 1) * magnitude
  const min = Math.floor(low / step) * step
  const max = Math.ceil(high / step) * step
  const ticks: number[] = []
  for (let tick = min; tick <= max + step / 2 && ticks.length < 50; tick += step) ticks.push(Math.round(tick / step) * step)
  return { min, max, ticks }
}

class Svg {
  readonly parts: string[] = []
  constructor(readonly font: string) {}
  rect(x: number, y: number, w: number, h: number, fill: string, radius = 0): void {
    if (w <= 0 || h <= 0) return
    this.parts.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(radius)}" fill="${fill}"/>`)
  }
  line(x1: number, y1: number, x2: number, y2: number, stroke: string, width = 1, dash = ""): void {
    this.parts.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${stroke}" stroke-width="${n(width)}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`)
  }
  path(d: string, attributes: string): void {
    this.parts.push(`<path d="${d}" ${attributes}/>`)
  }
  circle(cx: number, cy: number, r: number, fill: string, stroke = "none"): void {
    this.parts.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`)
  }
  text(x: number, y: number, value: string, options: { size?: number; anchor?: "start" | "middle" | "end"; fill?: string; weight?: string; rotate?: number } = {}): void {
    const size = options.size ?? 11
    const transform = options.rotate ? ` transform="rotate(${options.rotate} ${n(x)} ${n(y)})"` : ""
    this.parts.push(`<text x="${n(x)}" y="${n(y)}" font-family="${escapeXml(this.font)}" font-size="${size}" fill="${options.fill ?? MUTED}" text-anchor="${options.anchor ?? "start"}"${options.weight ? ` font-weight="${options.weight}"` : ""}${transform}>${escapeXml(value)}</text>`)
  }
}

function truncate(label: string, max: number): string {
  return label.length > max ? `${label.slice(0, Math.max(1, max - 1))}…` : label
}

interface Frame { left: number; top: number; right: number; bottom: number }

function plotFrame(model: ChartModel, legendRows: number, horizontal: boolean, longestCategory: number): Frame {
  const top = (model.title ? 38 : 16) + legendRows * 18
  const yAxisRoom = model.yAxisLabel ? 18 : 0
  const left = (horizontal ? Math.min(150, 14 + longestCategory * 6.2) : 52) + yAxisRoom
  const bottom = CHART_VIEWBOX.height - (horizontal ? 30 : 36) - (model.xAxisLabel ? 18 : 0)
  return { left, top, right: CHART_VIEWBOX.width - 18, bottom }
}

function drawLegend(svg: Svg, entries: Array<{ label: string; color: string }>, top: number): void {
  if (!entries.length) return
  // Center rows of legend chips that wrap at the chart width.
  const rows: Array<Array<{ label: string; color: string; width: number }>> = [[]]
  let rowWidth = 0
  for (const entry of entries) {
    const label = truncate(entry.label, 28)
    const width = 18 + label.length * 6.1 + 14
    if (rowWidth + width > CHART_VIEWBOX.width - 40 && rows[rows.length - 1]!.length) { rows.push([]); rowWidth = 0 }
    rows[rows.length - 1]!.push({ label, color: entry.color, width })
    rowWidth += width
  }
  rows.forEach((row, index) => {
    const total = row.reduce((sum, item) => sum + item.width, 0)
    let x = (CHART_VIEWBOX.width - total) / 2
    const y = top + index * 18
    for (const item of row) {
      svg.rect(x, y - 8, 10, 10, item.color, 2)
      svg.text(x + 15, y + 1, item.label, { size: 10.5 })
      x += item.width
    }
  })
}

export function legendRowCount(entries: number, labels: string[]): number {
  if (entries <= 0) return 0
  let rows = 1
  let width = 0
  for (const label of labels) {
    const w = 18 + Math.min(label.length, 28) * 6.1 + 14
    if (width + w > CHART_VIEWBOX.width - 40 && width > 0) { rows += 1; width = 0 }
    width += w
  }
  return rows
}

function axisTitles(svg: Svg, model: ChartModel, frame: Frame): void {
  if (model.xAxisLabel) svg.text((frame.left + frame.right) / 2, CHART_VIEWBOX.height - 8, truncate(model.xAxisLabel, 80), { size: 11, anchor: "middle", fill: INK })
  if (model.yAxisLabel) svg.text(14, (frame.top + frame.bottom) / 2, truncate(model.yAxisLabel, 50), { size: 11, anchor: "middle", fill: INK, rotate: -90 })
}

function valueAxis(svg: Svg, scale: ReturnType<typeof niceScale>, frame: Frame, horizontal: boolean, showGrid: boolean): (value: number) => number {
  const span = scale.max - scale.min || 1
  if (horizontal) {
    const x = (value: number) => frame.left + ((value - scale.min) / span) * (frame.right - frame.left)
    for (const tick of scale.ticks) {
      if (showGrid) svg.line(x(tick), frame.top, x(tick), frame.bottom, GRID)
      svg.text(x(tick), frame.bottom + 14, formatChartNumber(tick), { size: 10, anchor: "middle" })
    }
    return x
  }
  const y = (value: number) => frame.bottom - ((value - scale.min) / span) * (frame.bottom - frame.top)
  for (const tick of scale.ticks) {
    if (showGrid) svg.line(frame.left, y(tick), frame.right, y(tick), GRID)
    svg.text(frame.left - 6, y(tick) + 3.5, formatChartNumber(tick), { size: 10, anchor: "end" })
  }
  return y
}

function categoryLabels(svg: Svg, labels: string[], frame: Frame, horizontal: boolean): void {
  const count = labels.length
  if (horizontal) {
    const band = (frame.bottom - frame.top) / count
    const max = Math.max(4, Math.floor((frame.left - 12) / 6.2))
    labels.forEach((label, index) => svg.text(frame.left - 6, frame.top + band * (index + 0.5) + 3.5, truncate(label, max), { size: 10.5, anchor: "end" }))
    return
  }
  const band = (frame.right - frame.left) / count
  const max = Math.max(3, Math.floor(band / 6))
  const step = Math.max(1, Math.ceil(count / 24))
  labels.forEach((label, index) => {
    if (index % step) return
    svg.text(frame.left + band * (index + 0.5), frame.bottom + 15, truncate(label, max), { size: 10.5, anchor: "middle" })
  })
}

function barChart(svg: Svg, model: ChartModel, frame: Frame, colors: string[], horizontal: boolean, stacked: boolean): void {
  const { labels, datasets } = model
  let minimum = 0
  let maximum = 0
  if (stacked) {
    labels.forEach((_, index) => {
      let positive = 0
      let negative = 0
      for (const dataset of datasets) { const value = dataset.data[index] ?? 0; if (value >= 0) positive += value; else negative += value }
      maximum = Math.max(maximum, positive)
      minimum = Math.min(minimum, negative)
    })
  } else {
    for (const dataset of datasets) for (const value of dataset.data) { maximum = Math.max(maximum, value); minimum = Math.min(minimum, value) }
  }
  const scale = niceScale(minimum, maximum, true)
  const position = valueAxis(svg, scale, frame, horizontal, model.showGrid)
  const zero = position(0)
  const length = horizontal ? frame.bottom - frame.top : frame.right - frame.left
  const band = length / labels.length
  const inner = band * 0.72
  const slot = stacked ? inner : inner / datasets.length
  const radius = Math.min(model.barRadius, slot / 2)

  labels.forEach((_, index) => {
    const bandStart = (horizontal ? frame.top : frame.left) + band * index + (band - inner) / 2
    let positive = 0
    let negative = 0
    datasets.forEach((dataset, series) => {
      const value = dataset.data[index] ?? 0
      const base = stacked ? (value >= 0 ? positive : negative) : 0
      const end = base + value
      if (stacked) { if (value >= 0) positive = end; else negative = end }
      const a = position(base)
      const b = position(end)
      const offset = stacked ? 0 : series * slot
      const thickness = slot * (stacked ? 1 : 0.88)
      if (horizontal) svg.rect(Math.min(a, b), bandStart + offset, Math.abs(b - a), thickness, colors[series]!, radius)
      else svg.rect(bandStart + offset, Math.min(a, b), thickness, Math.abs(b - a), colors[series]!, radius)
      if (model.showValues && value !== 0) {
        if (horizontal) svg.text(Math.max(a, b) + 4, bandStart + offset + thickness / 2 + 3.5, formatChartNumber(value), { size: 9.5, fill: INK })
        else svg.text(bandStart + offset + thickness / 2, value >= 0 ? Math.min(a, b) - 4 : Math.max(a, b) + 11, formatChartNumber(value), { size: 9.5, anchor: "middle", fill: INK })
      }
    })
  })
  if (horizontal) svg.line(zero, frame.top, zero, frame.bottom, AXIS)
  else svg.line(frame.left, zero, frame.right, zero, AXIS)
  categoryLabels(svg, labels, frame, horizontal)
}

function lineChart(svg: Svg, model: ChartModel, frame: Frame, colors: string[], area: boolean): void {
  const { labels, datasets } = model
  const values = datasets.flatMap((dataset) => dataset.data)
  const scale = niceScale(Math.min(...values), Math.max(...values), area || model.beginAtZero)
  const y = valueAxis(svg, scale, frame, false, model.showGrid)
  const count = labels.length
  const x = (index: number) => count === 1 ? (frame.left + frame.right) / 2 : frame.left + 12 + (index / (count - 1)) * (frame.right - frame.left - 24)
  const baseline = y(Math.max(scale.min, Math.min(0, scale.max)))
  datasets.forEach((dataset, series) => {
    const points = dataset.data.map((value, index) => [x(index), y(value)] as const)
    const d = points.map(([px, py], index) => `${index ? "L" : "M"}${n(px)} ${n(py)}`).join(" ")
    if (area && points.length) {
      svg.path(`${d} L${n(points[points.length - 1]![0])} ${n(baseline)} L${n(points[0]![0])} ${n(baseline)} Z`, `fill="${colors[series]}" fill-opacity="0.18" stroke="none"`)
    }
    svg.path(d, `fill="none" stroke="${colors[series]}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"`)
    if (count <= 40) for (const [px, py] of points) svg.circle(px, py, 3, "#ffffff", colors[series])
    if (model.showValues) dataset.data.forEach((value, index) => svg.text(x(index), y(value) - 7, formatChartNumber(value), { size: 9.5, anchor: "middle", fill: INK }))
  })
  svg.line(frame.left, frame.bottom, frame.right, frame.bottom, AXIS)
  const band = (frame.right - frame.left - 24) / Math.max(1, count - 1)
  const max = Math.max(3, Math.floor(band / 6))
  const step = Math.max(1, Math.ceil(count / 24))
  labels.forEach((label, index) => { if (!(index % step)) svg.text(x(index), frame.bottom + 15, truncate(label, max), { size: 10.5, anchor: "middle" }) })
}

function scatterChart(svg: Svg, model: ChartModel, frame: Frame, colors: string[]): void {
  const points = model.datasets.map((dataset) => dataset.points)
  const xs = points.flat().map((point) => point[0])
  const ys = points.flat().map((point) => point[1])
  if (!xs.length) return
  // Pad the data range so no point sits on the frame.
  const padded = (values: number[]) => { const low = Math.min(...values); const high = Math.max(...values); const pad = (high - low || Math.abs(high) || 1) * 0.06; return [low - pad, high + pad] as const }
  const [xLow, xHigh] = padded(xs)
  const [yLow, yHigh] = padded(ys)
  const xScale = niceScale(model.beginAtZero ? Math.min(0, xLow) : xLow, xHigh, model.beginAtZero)
  const yScale = niceScale(model.beginAtZero ? Math.min(0, yLow) : yLow, yHigh, model.beginAtZero)
  const y = valueAxis(svg, yScale, frame, false, model.showGrid)
  const xSpan = xScale.max - xScale.min || 1
  const x = (value: number) => frame.left + ((value - xScale.min) / xSpan) * (frame.right - frame.left)
  for (const tick of xScale.ticks) {
    if (model.showGrid) svg.line(x(tick), frame.top, x(tick), frame.bottom, GRID)
    svg.text(x(tick), frame.bottom + 15, formatChartNumber(tick), { size: 10, anchor: "middle" })
  }
  svg.line(frame.left, frame.bottom, frame.right, frame.bottom, AXIS)
  svg.line(frame.left, frame.top, frame.left, frame.bottom, AXIS)
  points.forEach((series, index) => {
    for (const [px, py] of series) svg.circle(x(px), y(py), 3.6, colors[index]!)
    if (model.showValues) for (const [px, py] of series) svg.text(x(px) + 5, y(py) - 5, `(${formatChartNumber(px)}, ${formatChartNumber(py)})`, { size: 9, fill: INK })
  })
}

function pieChart(svg: Svg, model: ChartModel, top: number, donut: boolean): void {
  const dataset = model.datasets[0]
  if (!dataset) return
  const values = dataset.data.map((value) => Math.max(0, value))
  const total = values.reduce((sum, value) => sum + value, 0)
  const cx = CHART_VIEWBOX.width / 2
  const available = CHART_VIEWBOX.height - top - 18
  const cy = top + available / 2
  const r = Math.max(30, available / 2 - 4)
  const inner = donut ? r * 0.58 : 0
  if (total <= 0) {
    svg.circle(cx, cy, r, GRID)
    return
  }
  let angle = -Math.PI / 2
  values.forEach((value, index) => {
    if (value <= 0) return
    const sweep = (value / total) * Math.PI * 2
    const color = pieColor(model, index)
    if (sweep >= Math.PI * 2 - 1e-9) {
      svg.circle(cx, cy, r, color)
    } else {
      const end = angle + sweep
      const large = sweep > Math.PI ? 1 : 0
      const [x1, y1, x2, y2] = [cx + r * Math.cos(angle), cy + r * Math.sin(angle), cx + r * Math.cos(end), cy + r * Math.sin(end)]
      svg.path(`M${n(cx)} ${n(cy)} L${n(x1)} ${n(y1)} A${n(r)} ${n(r)} 0 ${large} 1 ${n(x2)} ${n(y2)} Z`, `fill="${color}" stroke="#ffffff" stroke-width="1.5"`)
    }
    if (model.showValues && sweep > 0.3) {
      const mid = angle + sweep / 2
      const labelRadius = donut ? (r + inner) / 2 : r * 0.64
      svg.text(cx + labelRadius * Math.cos(mid), cy + labelRadius * Math.sin(mid) + 3.5, `${Math.round((value / total) * 100)}%`, { size: 10.5, anchor: "middle", fill: "#ffffff", weight: "bold" })
    }
    angle += sweep
  })
  if (donut) {
    svg.circle(cx, cy, inner, "#ffffff")
    svg.text(cx, cy + 5, formatChartNumber(total), { size: 15, anchor: "middle", fill: INK, weight: "bold" })
  }
}

function pieColor(model: ChartModel, index: number): string {
  const sliceColors = model.datasets[0]?.colors
  const own = Array.isArray(sliceColors) ? sliceColors[index] : undefined
  return chartColor({ data: [], ...(typeof own === "string" ? { color: own } : {}) }, index)
}

export function chartDescription(model: ChartModel): string {
  const kind = model.chartType === "bar" ? "Bar chart" : `${model.chartType} chart`
  const series = model.chartType === "scatter"
    ? model.datasets.map((dataset) => `${dataset.label}: ${dataset.points.map(([x, y]) => `(${x}, ${y})`).join(", ")}`)
    : model.datasets.map((dataset) => `${dataset.label}: ${dataset.data.map((value, index) => `${model.labels[index] ?? ""} ${value}`).join(", ")}`)
  return [model.title ? `${kind}, ${model.title}` : kind, ...series].join("; ")
}

/** True when the chart has something to draw. */
export function chartHasData(model: ChartModel): boolean {
  if (model.chartType === "scatter") return model.datasets.some((dataset) => dataset.points.length > 0)
  return model.labels.length > 0 && model.datasets.length > 0
}

export function renderChartSvg(element: Record<string, unknown>, options: ChartSvgOptions = {}): ChartSvgResult {
  const model = normalizeChartData(element)
  // Keep spans finite: (MAX_VALUE - -MAX_VALUE) overflows to Infinity.
  const clamp = (value: number) => Math.max(-1e300, Math.min(1e300, value))
  for (const dataset of model.datasets) {
    dataset.data = dataset.data.map(clamp)
    dataset.points = dataset.points.map(([x, y]) => [clamp(x), clamp(y)])
  }
  const font = options.fontFamily ?? "sans-serif"
  const svg = new Svg(font)
  const { width, height } = CHART_VIEWBOX
  const type: ChartType = model.chartType
  const pie = type === "pie" || type === "donut"
  const colors = model.datasets.map((dataset, index) => chartColor(dataset, index))

  if (model.title) svg.text(width / 2, 22, truncate(model.title, 90), { size: 14, anchor: "middle", fill: INK, weight: "bold" })
  if (!chartHasData(model)) {
    svg.text(width / 2, height / 2, "Add categories and a series to display this chart.", { size: 12, anchor: "middle" })
  } else {
    const legend = pie
      ? model.labels.map((label, index) => ({ label, color: pieColor(model, index) }))
      : model.showLegend ? model.datasets.map((dataset, index) => ({ label: dataset.label ?? "Series", color: colors[index]! })) : []
    const legendTop = (model.title ? 40 : 16) + 2
    drawLegend(svg, legend, legendTop)
    const rows = legendRowCount(legend.length, legend.map((entry) => entry.label))
    if (pie) {
      pieChart(svg, model, legendTop + rows * 18, type === "donut")
    } else {
      const horizontal = type === "horizontalBar" || type === "stackedHorizontalBar"
      const longest = Math.max(0, ...model.labels.map((label) => label.length))
      const frame = plotFrame(model, rows, horizontal, longest)
      if (type === "line" || type === "area") lineChart(svg, model, frame, colors, type === "area")
      else if (type === "scatter") scatterChart(svg, model, frame, colors)
      else barChart(svg, model, frame, colors, horizontal, type === "stackedBar" || type === "stackedHorizontalBar")
      axisTitles(svg, model, frame)
    }
  }
  const description = chartDescription(model)
  const body = svg.parts.join("")
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img"><title>${escapeXml(description.slice(0, 2000))}</title>${body}</svg>`,
    width,
    height,
    description,
  }
}

export { CHART_TYPES }
