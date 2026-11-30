import { compileExpression, stripFunctionPrefix } from "@underleaf/document-core/function-expression"
import { DEFAULT_CHART_PALETTE, chartColor } from "./chart-model"
import { CHART_VIEWBOX, DEFAULT_CHART_THEME, formatChartNumber, niceScale, type ChartSvgOptions, type ChartSvgResult, type ChartTheme } from "./chart-svg"

/**
 * The one graph renderer: plots functions of x as inline SVG. The editor
 * preview and the print view draw this same output, in the chart's colors,
 * so a graph sits beside a chart as one family.
 */

export const DEFAULT_PLOT_RANGE = { xMin: -10, xMax: 10 } as const
const SAMPLES = 480
/** Space around the drawing; like a chart, a graph has no card or border. */
const PAD = 10
const MAX_FUNCTIONS = 8

export interface PlotFunction {
  expression: string
  label?: string
  color?: string
}

export interface PlotModel {
  functions: PlotFunction[]
  xMin: number
  xMax: number
  yMin?: number
  yMax?: number
  title: string
  xAxisLabel: string
  yAxisLabel: string
  showGrid: boolean
  showLegend: boolean
}

const finite = (value: unknown): number | undefined => typeof value === "number" && Number.isFinite(value) ? value : undefined
const str = (value: unknown): string => typeof value === "string" ? value : ""

/** Read a plot node leniently: bad fields fall back to defaults instead of failing the render. */
export function normalizePlotData(element: Record<string, unknown>): PlotModel {
  const functions = (Array.isArray(element.functions) ? element.functions : [])
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .map((item) => ({
      expression: str(item.expression),
      ...(typeof item.label === "string" && item.label.trim() ? { label: item.label } : {}),
      ...(typeof item.color === "string" ? { color: item.color } : {}),
    }))
    .slice(0, MAX_FUNCTIONS)
  let xMin = finite(element.xMin) ?? DEFAULT_PLOT_RANGE.xMin
  let xMax = finite(element.xMax) ?? DEFAULT_PLOT_RANGE.xMax
  if (xMin > xMax) [xMin, xMax] = [xMax, xMin]
  if (xMin === xMax) { xMin -= 1; xMax += 1 }
  let yMin = finite(element.yMin)
  let yMax = finite(element.yMax)
  if (yMin !== undefined && yMax !== undefined) {
    if (yMin > yMax) [yMin, yMax] = [yMax, yMin]
    if (yMin === yMax) { yMin -= 1; yMax += 1 }
  }
  const named = functions.filter((fn) => fn.expression.trim()).length
  return {
    functions,
    xMin,
    xMax,
    ...(yMin === undefined ? {} : { yMin }),
    ...(yMax === undefined ? {} : { yMax }),
    title: str(element.title),
    xAxisLabel: str(element.xAxisLabel),
    yAxisLabel: str(element.yAxisLabel),
    showGrid: element.showGrid !== false,
    showLegend: typeof element.showLegend === "boolean" ? element.showLegend : named > 1,
  }
}

const SUPERSCRIPT: Readonly<Record<string, string>> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻" }

/** Typeset an expression for reading: x^2 → x², 2*x → 2·x, pi → π, a spaced minus as −. */
export function prettyExpression(expression: string): string {
  return stripFunctionPrefix(expression)
    .replace(/\*\*/g, "^")
    .replace(/\^\(?(-?\d+)\)?(?![\d.])/g, (_all, digits: string) => [...digits].map((char) => SUPERSCRIPT[char] ?? char).join(""))
    .replace(/\s*\*\s*/g, "·")
    .replace(/\bpi\b/gi, "π")
    .replace(/ - /g, " − ")
}

/** The legend name for a curve: its label, else `y = …`. */
export function plotFunctionLabel(fn: PlotFunction): string {
  return fn.label?.trim() || `y = ${prettyExpression(fn.expression)}`
}

/** One parse error per function, or undefined where it compiles (or is blank). */
export function plotFunctionErrors(model: PlotModel): Array<string | undefined> {
  return model.functions.map((fn) => {
    if (!fn.expression.trim()) return undefined
    const compiled = compileExpression(fn.expression)
    return compiled.ok ? undefined : compiled.error
  })
}

export function plotDescription(model: PlotModel): string {
  const curves = model.functions.filter((fn) => fn.expression.trim()).map(plotFunctionLabel)
  const range = `for x from ${formatChartNumber(model.xMin)} to ${formatChartNumber(model.xMax)}`
  const head = model.title ? `Graph, ${model.title}` : "Graph"
  return curves.length ? `${head}: ${curves.join("; ")} ${range}` : `${head} with no functions`
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&apos;" })[char] ?? char)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
}

const n = (value: number): string => {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? "0" : String(rounded)
}

function truncate(label: string, max: number): string {
  return label.length > max ? `${label.slice(0, Math.max(1, max - 1))}…` : label
}

interface Curve { color: string; samples: Array<[number, number]> }

function sample(expression: string, xMin: number, xMax: number): Array<[number, number]> | undefined {
  const compiled = compileExpression(expression)
  if (!compiled.ok) return undefined
  const points: Array<[number, number]> = []
  for (let i = 0; i <= SAMPLES; i++) {
    const x = xMin + ((xMax - xMin) * i) / SAMPLES
    const y = compiled.evaluate(x)
    points.push([x, y])
  }
  return points
}

/** The y range that shows the curves, ignoring the tails of asymptotes (2nd–98th percentile). */
function fitY(curves: Curve[]): [number, number] {
  const values = curves.flatMap((curve) => curve.samples.map(([, y]) => y)).filter((y) => Number.isFinite(y)).sort((a, b) => a - b)
  if (!values.length) return [-1, 1]
  const at = (q: number) => values[Math.min(values.length - 1, Math.max(0, Math.round(q * (values.length - 1))))]!
  let low = at(0.02)
  let high = at(0.98)
  // A curve that is flat away from its tails (a step, a constant) keeps its full range.
  if (high - low < 1e-9) { low = values[0]!; high = values[values.length - 1]! }
  if (high - low < 1e-9) { low -= 1; high += 1 }
  const pad = (high - low) * 0.06
  return [low - pad, high + pad]
}

/** A path through the samples that lifts the pen at gaps and across asymptotes. */
function curvePath(samples: Array<[number, number]>, px: (x: number) => number, py: (y: number) => number, yMin: number, yMax: number): string {
  const span = yMax - yMin
  const limit = (y: number) => Math.max(yMin - span * 2, Math.min(yMax + span * 2, y))
  let d = ""
  let pen = false
  let prev: [number, number] | undefined
  for (const point of samples) {
    const [x, y] = point
    if (!Number.isFinite(y)) { pen = false; prev = undefined; continue }
    const outside = (value: number) => value < yMin - span || value > yMax + span
    // A jump from far above to far below (or back) is an asymptote, not a steep line.
    const jump = prev !== undefined && Math.abs(y - prev[1]) > span * 1.5 && (outside(y) || outside(prev[1]))
    if (!pen || jump) d += `M${n(px(x))} ${n(py(limit(y)))}`
    else d += `L${n(px(x))} ${n(py(limit(y)))}`
    pen = true
    prev = point
  }
  return d
}

export function renderPlotSvg(element: Record<string, unknown>, options: ChartSvgOptions = {}): ChartSvgResult {
  const model = normalizePlotData(element)
  let theme: ChartTheme = { ...DEFAULT_CHART_THEME, ...options.theme }
  if (!theme.palette.length) theme = { ...theme, palette: DEFAULT_CHART_PALETTE }
  const font = escapeXml(options.fontFamily ?? "sans-serif")
  const { width, height } = CHART_VIEWBOX
  const parts: string[] = []
  const text = (x: number, y: number, value: string, opts: { size?: number; anchor?: "start" | "middle" | "end"; fill?: string; weight?: string; rotate?: number } = {}) => {
    const transform = opts.rotate ? ` transform="rotate(${opts.rotate} ${n(x)} ${n(y)})"` : ""
    parts.push(`<text x="${n(x)}" y="${n(y)}" font-family="${font}" font-size="${opts.size ?? 11}" fill="${opts.fill ?? theme.muted}" text-anchor="${opts.anchor ?? "start"}"${opts.weight ? ` font-weight="${opts.weight}"` : ""}${transform}>${escapeXml(value)}</text>`)
  }
  const line = (x1: number, y1: number, x2: number, y2: number, stroke: string, strokeWidth = 1) =>
    parts.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${stroke}" stroke-width="${n(strokeWidth)}"/>`)

  if (model.title) text(PAD, PAD + 18, truncate(model.title, 80), { size: 14, fill: theme.ink, weight: "600" })

  const drawn = model.functions
    .map((fn, index) => ({ fn, color: chartColor({ data: [], ...(fn.color ? { color: fn.color } : {}) }, index, theme.palette) }))
    .filter(({ fn }) => fn.expression.trim())
  const curves: Array<Curve & { label: string }> = []
  const errors: string[] = []
  for (const { fn, color } of drawn) {
    const samples = sample(fn.expression, model.xMin, model.xMax)
    if (samples) curves.push({ color, samples, label: plotFunctionLabel(fn) })
    else errors.push(stripFunctionPrefix(fn.expression))
  }

  // Legend: one row, wrapping like the chart's.
  const legend = model.showLegend ? curves : []
  const legendTop = model.title ? 50 : 20
  let legendRows = 0
  if (legend.length) {
    legendRows = 1
    let x = PAD
    for (const curve of legend) {
      const label = truncate(curve.label, 32)
      const itemWidth = 20 + label.length * 5.8 + 16
      if (x + itemWidth > width - PAD && x > PAD) { legendRows++; x = PAD }
      const y = legendTop + (legendRows - 1) * 20
      parts.push(`<line x1="${n(x)}" y1="${n(y - 3.5)}" x2="${n(x + 12)}" y2="${n(y - 3.5)}" stroke="${curve.color}" stroke-width="2" stroke-linecap="round"/>`)
      text(x + 17, y, label, { size: 10.5 })
      x += itemWidth
    }
  }

  const frame = {
    left: PAD + 34 + (model.yAxisLabel ? 18 : 0),
    top: (model.title ? 52 : 22) + legendRows * 20 + 6,
    right: width - PAD - 6,
    bottom: height - PAD - 22 - (model.xAxisLabel ? 18 : 0),
  }

  const xScale = niceScale(model.xMin, model.xMax, false, 8)
  const [fitLow, fitHigh] = fitY(curves)
  const yLow = model.yMin ?? fitLow
  const yHigh = model.yMax ?? fitHigh
  const yScale = model.yMin !== undefined && model.yMax !== undefined
    ? { min: yLow, max: yHigh, ticks: niceScale(yLow, yHigh, false, 6).ticks.filter((tick) => tick >= yLow - 1e-9 && tick <= yHigh + 1e-9) }
    : niceScale(Math.min(yLow, yHigh), Math.max(yLow, yHigh), false, 6)
  const xTicks = xScale.ticks.filter((tick) => tick >= model.xMin - 1e-9 && tick <= model.xMax + 1e-9)
  const px = (x: number) => frame.left + ((x - model.xMin) / (model.xMax - model.xMin)) * (frame.right - frame.left)
  const py = (y: number) => frame.bottom - ((y - yScale.min) / (yScale.max - yScale.min)) * (frame.bottom - frame.top)

  if (model.showGrid) {
    for (const tick of xTicks) line(px(tick), frame.top, px(tick), frame.bottom, theme.grid, 0.75)
    for (const tick of yScale.ticks) line(frame.left, py(tick), frame.right, py(tick), theme.grid, 0.75)
  }
  // The axes through the origin where they fall inside the view; otherwise a baseline along the bottom.
  if (model.xMin < 0 && model.xMax > 0) line(px(0), frame.top, px(0), frame.bottom, theme.axis)
  const yZero = yScale.min < 0 && yScale.max > 0 ? py(0) : frame.bottom
  line(frame.left, yZero, frame.right, yZero, theme.axis)
  for (const tick of xTicks) text(px(tick), frame.bottom + 16, formatChartNumber(tick), { size: 10, anchor: "middle" })
  for (const tick of yScale.ticks) text(frame.left - 8, py(tick) + 3.5, formatChartNumber(tick), { size: 10, anchor: "end" })
  if (model.xAxisLabel) text((frame.left + frame.right) / 2, height - PAD, truncate(model.xAxisLabel, 70), { size: 10.5, anchor: "middle" })
  if (model.yAxisLabel) text(PAD + 8, (frame.top + frame.bottom) / 2, truncate(model.yAxisLabel, 50), { size: 10.5, anchor: "middle", rotate: -90 })

  const clipId = `ul-plot-${Math.abs(hash(JSON.stringify([model.functions, model.xMin, model.xMax, yScale.min, yScale.max])))}`
  const curvePaths = curves.map((curve) => {
    const d = curvePath(curve.samples, px, py, yScale.min, yScale.max)
    return d ? `<path d="${d}" fill="none" stroke="${curve.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : ""
  }).join("")
  const defs = `<defs><clipPath id="${clipId}"><rect x="${n(frame.left)}" y="${n(frame.top)}" width="${n(frame.right - frame.left)}" height="${n(frame.bottom - frame.top)}"/></clipPath></defs>`
  parts.push(`<g clip-path="url(#${clipId})">${curvePaths}</g>`)

  const midX = (frame.left + frame.right) / 2
  const midY = (frame.top + frame.bottom) / 2
  if (!drawn.length) text(midX, midY, "Add a function of x, such as sin(x).", { size: 12, anchor: "middle" })
  else if (errors.length) text(midX, frame.bottom - 12, truncate(`Can’t read ${errors.map((e) => `“${e}”`).join(", ")}`, 90), { size: 10.5, anchor: "middle" })

  const description = plotDescription(model)
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img"><title>${escapeXml(description.slice(0, 2000))}</title>${defs}${parts.join("")}</svg>`,
    width,
    height,
    description,
  }
}

function hash(value: string): number {
  let h = 5381
  for (let i = 0; i < value.length; i++) h = ((h << 5) + h + value.charCodeAt(i)) | 0
  return h
}
