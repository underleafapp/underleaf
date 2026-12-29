import type { ResolvedTheme } from "@underleaf/document-core/theme"
import { comparisonBars } from "./comparison-bars"
import { DEFAULT_CHART_PALETTE, chartColor, normalizeChartData, type ChartModel, type ChartType } from "./chart-model"

/**
 * The one chart renderer. The editor preview, the PDF (the print view embeds the SVG)
 * and the DOCX/HTML raster all draw from this output, so a chart looks the
 * same on every surface and a new chart kind only has to be written once.
 */

export const CHART_VIEWBOX = { width: 640, height: 380 } as const

/** The colors a chart draws with. A themed document passes its own; the editor maps the defaults onto its theme variables. */
export interface ChartTheme {
  compactBars?: boolean
  ink: string
  muted: string
  grid: string
  axis: string
  /** The page the chart sits on: slice gaps, marker fills and the card. */
  surface: string
  palette: readonly string[]
  /** Document corner radius in pt; 0 draws square corners everywhere. */
  radius: number
}

export const DEFAULT_CHART_THEME: ChartTheme = {
  ink: "#1f2937", muted: "#6b7280", grid: "#e5e7eb", axis: "#9ca3af", surface: "#ffffff",
  palette: DEFAULT_CHART_PALETTE, radius: 5,
}

/** Chart colors for a resolved document theme: its palette and neutrals, on its page color. */
export function chartThemeOf(theme: ResolvedTheme): ChartTheme {
  return { ink: theme.ink, muted: theme.muted, grid: theme.rule, axis: theme.faint, surface: theme.bg, palette: theme.chart, radius: theme.radius, compactBars: theme.id === "memo" }
}

export interface ChartSvgOptions {
  /** CSS font family for every label. */
  fontFamily?: string
  theme?: Partial<ChartTheme>
}

export interface ChartSvgResult {
  svg: string
  width: number
  height: number
  /** A one-line text alternative listing every value. */
  description: string
}

// Colors for the render in progress. The renderer is synchronous, so a module slot is safe.
let T: ChartTheme = DEFAULT_CHART_THEME
/** Space around the drawing. A chart has no card or border: it sits on the page like any figure. */
const PAD = 10
const INK = (): string => T.ink
const MUTED = (): string => T.muted
const GRID = (): string => T.grid
const AXIS = (): string => T.axis
const cornerScale = (): number => T.radius / DEFAULT_CHART_THEME.radius

export function escapeXml(value: string): string {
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
  // Past a trillion (or below a ten-thousandth) a suffix no longer helps: 1.5e300, 2e-7.
  if (abs >= 1e12 || (abs > 0 && abs < 1e-4)) return value.toExponential(2).replace(/\.?0+e/, "e").replace("e+", "e")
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

/** A smooth curve through the points that never overshoots between them (monotone cubic). */
function smoothPath(points: ReadonlyArray<readonly [number, number]>): string {
  if (points.length < 3) return points.map(([px, py], index) => `${index ? "L" : "M"}${n(px)} ${n(py)}`).join(" ")
  const dx = points.slice(1).map((point, i) => point[0] - points[i]![0])
  const slope = points.slice(1).map((point, i) => dx[i]! === 0 ? 0 : (point[1] - points[i]![1]) / dx[i]!)
  const tangent = points.map((_, i) => i === 0 ? slope[0]! : i === points.length - 1 ? slope[i - 1]! : slope[i - 1]! * slope[i]! <= 0 ? 0 : (slope[i - 1]! + slope[i]!) / 2)
  for (let i = 0; i < slope.length; i++) {
    if (slope[i] === 0) { tangent[i] = 0; tangent[i + 1] = 0; continue }
    const a = tangent[i]! / slope[i]!
    const b = tangent[i + 1]! / slope[i]!
    const h = Math.hypot(a, b)
    if (h > 3) { tangent[i] = (3 * a / h) * slope[i]!; tangent[i + 1] = (3 * b / h) * slope[i]! }
  }
  let d = `M${n(points[0]![0])} ${n(points[0]![1])}`
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i]!
    const [x1, y1] = points[i + 1]!
    const step = (x1 - x0) / 3
    d += ` C${n(x0 + step)} ${n(y0 + tangent[i]! * step)} ${n(x1 - step)} ${n(y1 - tangent[i + 1]! * step)} ${n(x1)} ${n(y1)}`
  }
  return d
}

function hashId(value: string): string {
  let h = 5381
  for (let i = 0; i < value.length; i++) h = ((h << 5) + h + value.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

export class Svg {
  readonly parts: string[] = []
  readonly defs: string[] = []
  constructor(readonly font: string) {}
  rect(x: number, y: number, w: number, h: number, fill: string, radius = 0): void {
    if (w <= 0 || h <= 0) return
    this.parts.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(radius)}" fill="${fill}"/>`)
  }
  line(x1: number, y1: number, x2: number, y2: number, stroke: string, width = 1, dash = ""): void {
    this.parts.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${stroke}" stroke-width="${n(width)}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`)
  }
  /** A bar with only its free end rounded, so it grows out of the axis cleanly. `end`: which side is free. */
  bar(x: number, y: number, w: number, h: number, fill: string, radius: number, end: "top" | "bottom" | "right" | "left" | "none"): void {
    if (w <= 0 || h <= 0) return
    const r = Math.max(0, Math.min(radius, w / 2, h / 2))
    if (!r || end === "none") { this.rect(x, y, w, h, fill, r); return }
    const [x2, y2] = [x + w, y + h]
    const d = end === "top"
      ? `M${n(x)} ${n(y2)} V${n(y + r)} Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)} H${n(x2 - r)} Q${n(x2)} ${n(y)} ${n(x2)} ${n(y + r)} V${n(y2)} Z`
      : end === "bottom"
        ? `M${n(x)} ${n(y)} V${n(y2 - r)} Q${n(x)} ${n(y2)} ${n(x + r)} ${n(y2)} H${n(x2 - r)} Q${n(x2)} ${n(y2)} ${n(x2)} ${n(y2 - r)} V${n(y)} Z`
        : end === "right"
          ? `M${n(x)} ${n(y)} H${n(x2 - r)} Q${n(x2)} ${n(y)} ${n(x2)} ${n(y + r)} V${n(y2 - r)} Q${n(x2)} ${n(y2)} ${n(x2 - r)} ${n(y2)} H${n(x)} Z`
          : `M${n(x2)} ${n(y)} H${n(x + r)} Q${n(x)} ${n(y)} ${n(x)} ${n(y + r)} V${n(y2 - r)} Q${n(x)} ${n(y2)} ${n(x + r)} ${n(y2)} H${n(x2)} Z`
    this.path(d, `fill="${fill}"`)
  }
  path(d: string, attributes: string): void {
    this.parts.push(`<path d="${d}" ${attributes}/>`)
  }
  circle(cx: number, cy: number, r: number, fill: string, stroke = "none", strokeWidth = 1.5): void {
    this.parts.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>`)
  }
  text(x: number, y: number, value: string, options: { size?: number; anchor?: "start" | "middle" | "end"; fill?: string; weight?: string; rotate?: number } = {}): void {
    const size = options.size ?? 11
    const transform = options.rotate ? ` transform="rotate(${options.rotate} ${n(x)} ${n(y)})"` : ""
    this.parts.push(`<text x="${n(x)}" y="${n(y)}" font-family="${escapeXml(this.font)}" font-size="${size}" fill="${options.fill ?? MUTED()}" text-anchor="${options.anchor ?? "start"}"${options.weight ? ` font-weight="${options.weight}"` : ""}${transform}>${escapeXml(value)}</text>`)
  }
}

/** Cuts by characters, so an emoji is never split into half a surrogate pair. */
export function truncate(label: string, max: number): string {
  if (label.length <= max) return label
  const chars = Array.from(label)
  return chars.length > max ? `${chars.slice(0, Math.max(1, max - 1)).join("")}…` : label
}

interface Frame { left: number; top: number; right: number; bottom: number }

/** Legend rows that fit the usual height; each row past them makes the drawing taller, not the plot smaller. */
const LEGEND_ROWS = 4

function plotFrame(model: ChartModel, legendRows: number, horizontal: boolean, longestCategory: number, height: number): Frame {
  const top = (model.title ? 52 : 22) + legendRows * 20 + 6
  const yAxisRoom = model.yAxisLabel ? 18 : 0
  const left = PAD + (horizontal ? Math.min(140, 12 + longestCategory * 5.8) : 34) + yAxisRoom
  const bottom = height - PAD - 22 - (model.xAxisLabel ? 18 : 0)
  return { left, top, right: CHART_VIEWBOX.width - PAD - 6, bottom }
}

/** Draws the legend and returns how many rows it took. */
function drawLegend(svg: Svg, entries: Array<{ label: string; color: string }>, top: number): number {
  if (!entries.length) return 0
  // Left-aligned rows of legend dots that wrap at the chart width.
  const rows: Array<Array<{ label: string; color: string; width: number }>> = [[]]
  let rowWidth = 0
  for (const entry of entries) {
    const label = truncate(entry.label, 28)
    const width = 14 + label.length * 7.6 + 16
    if (rowWidth + width > CHART_VIEWBOX.width - PAD * 2 && rows[rows.length - 1]!.length) { rows.push([]); rowWidth = 0 }
    rows[rows.length - 1]!.push({ label, color: entry.color, width })
    rowWidth += width
  }
  rows.forEach((row, index) => {
    let x = PAD
    const y = top + index * 20
    for (const item of row) {
      svg.circle(x + 3.5, y - 3.5, 3.5, item.color)
      svg.text(x + 11, y, item.label, { size: 13 })
      x += item.width
    }
  })
  return rows.length
}

function axisTitles(svg: Svg, model: ChartModel, frame: Frame, height: number): void {
  if (model.xAxisLabel) svg.text((frame.left + frame.right) / 2, height - PAD, truncate(model.xAxisLabel, 72), { size: 13, anchor: "middle" })
  if (model.yAxisLabel) svg.text(PAD + 8, (frame.top + frame.bottom) / 2, truncate(model.yAxisLabel, 40), { size: 13, anchor: "middle", rotate: -90 })
}

function valueAxis(svg: Svg, scale: ReturnType<typeof niceScale>, frame: Frame, horizontal: boolean, showGrid: boolean): (value: number) => number {
  const span = scale.max - scale.min || 1
  if (horizontal) {
    const x = (value: number) => frame.left + ((value - scale.min) / span) * (frame.right - frame.left)
    for (const tick of scale.ticks) {
      if (showGrid) svg.line(x(tick), frame.top, x(tick), frame.bottom, GRID(), 0.75)
      svg.text(x(tick), frame.bottom + 16, formatChartNumber(tick), { size: 10, anchor: "middle" })
    }
    return x
  }
  const y = (value: number) => frame.bottom - ((value - scale.min) / span) * (frame.bottom - frame.top)
  for (const tick of scale.ticks) {
    if (showGrid) svg.line(frame.left, y(tick), frame.right, y(tick), GRID(), 0.75)
    const label = formatChartNumber(tick)
    svg.text(frame.left - 8, y(tick) + 4, label, { size: label.length <= 4 ? 13 : 10, anchor: "end" })
  }
  return y
}

function categoryLabels(svg: Svg, labels: string[], frame: Frame, horizontal: boolean): void {
  const count = labels.length
  if (horizontal) {
    const band = (frame.bottom - frame.top) / count
    const max = Math.max(4, Math.floor((frame.left - 12) / 6.2))
    labels.forEach((label, index) => svg.text(frame.left - 8, frame.top + band * (index + 0.5) + 3.5, truncate(label, max), { size: 10.5, anchor: "end" }))
    return
  }
  const band = (frame.right - frame.left) / count
  const max = Math.max(3, Math.floor(band / 6))
  const step = Math.max(1, Math.ceil(count / 24))
  labels.forEach((label, index) => {
    if (index % step) return
    svg.text(frame.left + band * (index + 0.5), frame.bottom + 17, truncate(label, max), { size: 10.5, anchor: "middle" })
  })
}

/** The last series with a value on this side of zero: the outer end of a stack. */
function lastOfSign(datasets: ChartModel["datasets"], index: number, sign: 1 | -1): number {
  for (let i = datasets.length - 1; i >= 0; i--) if ((datasets[i]!.data[index] ?? 0) * sign > 0) return i
  return -1
}

function barChart(svg: Svg, model: ChartModel, frame: Frame, colors: string[], horizontal: boolean, stacked: boolean, explicitRadius?: number): void {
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
  const inner = Math.min(band * (datasets.length > 1 && !stacked ? 0.7 : 0.5), 52 * (stacked ? 1 : datasets.length))
  const gap = stacked || datasets.length < 2 ? 0 : Math.min(3, inner * 0.04)
  const slot = stacked ? inner : (inner - gap * (datasets.length - 1)) / datasets.length
  const radius = Math.min(explicitRadius ?? 3 * cornerScale(), slot / 2)
  // Stacked segments part with a hairline of page color, so the stack reads as distinct pieces.
  const seam = stacked && datasets.length > 1 ? 1 : 0

  labels.forEach((_, index) => {
    const bandStart = (horizontal ? frame.top : frame.left) + band * index + (band - inner) / 2
    let positive = 0
    let negative = 0
    datasets.forEach((dataset, series) => {
      const value = dataset.data[index] ?? 0
      const base = stacked ? (value >= 0 ? positive : negative) : 0
      const end = base + value
      if (stacked) { if (value >= 0) positive = end; else negative = end }
      const direction = horizontal ? (value >= 0 ? 1 : -1) : (value >= 0 ? -1 : 1)
      const a = position(base) + (base !== 0 ? direction * seam : 0)
      const b = position(end)
      const offset = stacked ? 0 : series * (slot + gap)
      const thickness = slot
      // Stacked segments are square except the outermost one, so the stack reads as one rounded bar.
      const outer = !stacked || series === lastOfSign(datasets, index, value >= 0 ? 1 : -1)
      if (horizontal) svg.bar(Math.min(a, b), bandStart + offset, Math.abs(b - a), thickness, colors[series]!, radius, !outer ? "none" : value >= 0 ? "right" : "left")
      else svg.bar(bandStart + offset, Math.min(a, b), thickness, Math.abs(b - a), colors[series]!, radius, !outer ? "none" : value >= 0 ? "top" : "bottom")
      if (model.showValues && value !== 0) {
        if (horizontal) svg.text(Math.max(a, b) + 5, bandStart + offset + thickness / 2 + 3.5, formatChartNumber(value), { size: 10, fill: INK(), weight: "500" })
        else svg.text(bandStart + offset + thickness / 2, value >= 0 ? Math.min(a, b) - 5 : Math.max(a, b) + 12, formatChartNumber(value), { size: 10, anchor: "middle", fill: INK(), weight: "500" })
      }
    })
  })
  if (horizontal) svg.line(zero, frame.top, zero, frame.bottom, AXIS())
  else svg.line(frame.left, zero, frame.right, zero, AXIS())
  categoryLabels(svg, labels, frame, horizontal)
}

function lineChart(svg: Svg, model: ChartModel, frame: Frame, colors: string[], area: boolean): void {
  const { labels, datasets } = model
  const values = datasets.flatMap((dataset) => dataset.data)
  const scale = niceScale(Math.min(...values), Math.max(...values), area || model.beginAtZero)
  const y = valueAxis(svg, scale, frame, false, model.showGrid)
  const count = labels.length
  const x = (index: number) => count === 1 ? (frame.left + frame.right) / 2 : frame.left + 8 + (index / (count - 1)) * (frame.right - frame.left - 16)
  const baseline = y(Math.max(scale.min, Math.min(0, scale.max)))
  datasets.forEach((dataset, series) => {
    const points = dataset.data.map((value, index) => [x(index), y(value)] as const)
    const d = smoothPath(points)
    if (area && points.length) {
      const id = `ul-area-${hashId(`${colors[series]}${series}${model.title}${datasets.length}`)}-${series}`
      svg.defs.push(`<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${colors[series]}" stop-opacity="0.18"/><stop offset="1" stop-color="${colors[series]}" stop-opacity="0"/></linearGradient>`)
      svg.path(`${d} L${n(points[points.length - 1]![0])} ${n(baseline)} L${n(points[0]![0])} ${n(baseline)} Z`, `fill="url(#${id})" stroke="none"`)
    }
    svg.path(d, `fill="none" stroke="${colors[series]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"`)
    // One dot where the line ends; values shown get a dot each.
    const last = points[points.length - 1]
    if (model.showValues) for (const [px, py] of points) svg.circle(px, py, 2.5, colors[series]!)
    else if (last) svg.circle(last[0], last[1], 3, colors[series]!, T.surface, 1.5)
    if (model.showValues) dataset.data.forEach((value, index) => {
      const label = formatChartNumber(value)
      const py = y(value)
      svg.text(x(index), py < frame.top + 20 ? py + 19 : py - 9, label,
        { size: count <= 12 && label.length <= 5 ? 13 : 10, anchor: "middle", fill: INK(), weight: "500" })
    })
  })
  svg.line(frame.left, frame.bottom, frame.right, frame.bottom, AXIS())
  const band = (frame.right - frame.left - 16) / Math.max(1, count - 1)
  const max = Math.max(3, Math.floor(band / (count <= 16 ? 8 : 6)))
  const step = Math.max(1, Math.ceil(count / 24))
  labels.forEach((label, index) => { if (!(index % step)) svg.text(x(index), frame.bottom + 17, truncate(label, max), { size: count <= 16 ? 13 : 10.5, anchor: index === count - 1 && count > 1 && label.length > 5 ? "end" : "middle" }) })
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
    if (model.showGrid) svg.line(x(tick), frame.top, x(tick), frame.bottom, GRID(), 0.75)
    svg.text(x(tick), frame.bottom + 16, formatChartNumber(tick), { size: 10, anchor: "middle" })
  }
  svg.line(frame.left, frame.bottom, frame.right, frame.bottom, AXIS())
  points.forEach((series, index) => {
    for (const [px, py] of series) svg.circle(x(px), y(py), 4, colors[index]!, T.surface, 1)
    if (model.showValues) for (const [px, py] of series) svg.text(x(px) + 5, y(py) - 5, `(${formatChartNumber(px)}, ${formatChartNumber(py)})`, { size: 9, fill: INK() })
  })
}

function pieChart(svg: Svg, model: ChartModel, top: number, donut: boolean, height: number): void {
  const dataset = model.datasets[0]
  if (!dataset) return
  const values = dataset.data.map((value) => Math.max(0, value))
  const total = values.reduce((sum, value) => sum + value, 0)
  const cx = CHART_VIEWBOX.width / 2
  const available = height - top - PAD - 8
  const cy = top + available / 2
  const r = Math.max(30, available / 2 - 4)
  const inner = donut ? r * 0.72 : 0
  if (total <= 0) {
    svg.circle(cx, cy, r, GRID())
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
      svg.path(`M${n(cx)} ${n(cy)} L${n(x1)} ${n(y1)} A${n(r)} ${n(r)} 0 ${large} 1 ${n(x2)} ${n(y2)} Z`, `fill="${color}" stroke="${T.surface}" stroke-width="2" stroke-linejoin="round"`)
    }
    if (model.showValues && sweep > 0.3) {
      const mid = angle + sweep / 2
      const labelRadius = donut ? (r + inner) / 2 : r * 0.64
      svg.text(cx + labelRadius * Math.cos(mid), cy + labelRadius * Math.sin(mid) + 3.5, `${Math.round((value / total) * 100)}%`, { size: 10.5, anchor: "middle", fill: "#ffffff", weight: "500" })
    }
    angle += sweep
  })
  if (donut) {
    svg.circle(cx, cy, inner, T.surface)
    svg.text(cx, cy + 4, formatChartNumber(total), { size: 20, anchor: "middle", fill: INK(), weight: "600" })
    svg.text(cx, cy + 20, "Total", { size: 10, anchor: "middle" })
  }
}

function pieColor(model: ChartModel, index: number): string {
  const sliceColors = model.datasets[0]?.colors
  const own = Array.isArray(sliceColors) ? sliceColors[index] : undefined
  return chartColor({ data: [], ...(typeof own === "string" ? { color: own } : {}) }, index, T.palette)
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
  T = { ...DEFAULT_CHART_THEME, ...options.theme }
  if (!T.palette.length) T = { ...T, palette: DEFAULT_CHART_PALETTE }
  const font = options.fontFamily ?? "sans-serif"
  const svg = new Svg(font)
  let width: number = CHART_VIEWBOX.width
  let height: number = CHART_VIEWBOX.height
  const type: ChartType = model.chartType
  const pie = type === "pie" || type === "donut"
  const colors = model.datasets.map((dataset, index) => chartColor(dataset, index, T.palette))

  const compact = comparisonBars(svg, model, element, T, colors[0])
  if (model.title) svg.text(PAD, PAD + 18, truncate(model.title, 80), { size: 14, fill: INK(), weight: "600" })
  if (compact) {
    width = compact.width
    height = compact.height
  } else if (!chartHasData(model)) {
    svg.text(width / 2, height / 2, "Add categories and a series to display this chart.", { size: 12, anchor: "middle" })
  } else {
    const legend = pie
      ? model.labels.map((label, index) => ({ label, color: pieColor(model, index) }))
      : model.showLegend ? model.datasets.map((dataset, index) => ({ label: dataset.label ?? "Series", color: colors[index]! })) : []
    const legendTop = model.title ? 50 : 20
    const rows = drawLegend(svg, legend, legendTop)
    height += Math.max(0, rows - LEGEND_ROWS) * 20
    if (pie) {
      pieChart(svg, model, legendTop + (rows ? rows * 20 - 4 : -10), type === "donut", height)
    } else {
      const horizontal = type === "horizontalBar" || type === "stackedHorizontalBar"
      const longest = Math.max(0, ...model.labels.map((label) => label.length))
      const frame = plotFrame(model, rows, horizontal, longest, height)
      if (type === "line" || type === "area") lineChart(svg, model, frame, colors, type === "area")
      else if (type === "scatter") scatterChart(svg, model, frame, colors)
      else barChart(svg, model, frame, colors, horizontal, type === "stackedBar" || type === "stackedHorizontalBar", typeof (element.barRadius ?? element.barRoundness) === "number" ? model.barRadius : undefined)
      axisTitles(svg, model, frame, height)
    }
  }
  const description = chartDescription(model)
  const body = (svg.defs.length ? `<defs>${svg.defs.join("")}</defs>` : "") + svg.parts.join("")
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img"><title>${escapeXml(description.slice(0, 2000))}</title>${body}</svg>`,
    width,
    height,
    description,
  }
}
