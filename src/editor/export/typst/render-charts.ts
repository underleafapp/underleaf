import type { TElement } from "platejs"
import { normalizeChartData, chartColor } from "@/lib/chart-model"
import { addDiagnostic, captionText, safePositiveNumber } from "./render-common"
import type { ChartNode } from "./node-types"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"

export function renderBarChart(node: TElement, ctx: TypstRenderContext): string {
  const record = node as ChartNode
  const model = normalizeChartData(record)
  for (const index of model.invalidColorIndexes) {
    if (index < model.datasets.length) addDiagnostic(ctx, "Invalid chart color was ignored.")
  }
  const { labels, datasets } = model
  const colors = datasets.map((dataset, index) => `rgb("${chartColor(dataset, index)}")`)
  if (labels.length === 0 || datasets.length === 0) {
    addDiagnostic(ctx, "Empty chart rendered as a visible placeholder.")
    return `#text(fill: luma(115))[Empty chart]`
  }
  const title = model.title
  let maxValue = 0
  let minValue = 0
  for (const dataset of datasets) for (const value of dataset.data) {
    maxValue = Math.max(maxValue, value)
    minValue = Math.min(minValue, value)
  }
  const scale = Math.max(Math.abs(minValue), maxValue, 1)
  const upper = maxValue / scale
  const range = upper - minValue / scale || 1
  const plotW = 9
  const plotH = 4.5
  const groupW = plotW / labels.length
  const barW = (groupW * 0.7) / datasets.length
  const baseline = 0.5 + (upper / range) * plotH
  const showValues = record.showValues === true || record.showValueLabels === true
  const rawRadius = record.barRadius ?? record.barRoundness
  const radius = rawRadius === 0 ? 0 : Math.max(0, Math.min(safePositiveNumber(rawRadius, 1), 20))

  const lines: string[] = []
  lines.push(`#stack(dir: ttb, spacing: 0pt)[`)
  if (title) {
    lines.push(`  #text(size: 11pt, weight: "bold", fill: rgb("#1F2937"))${typstWriter.label(title)}`)
    lines.push(`  #v(0.2cm)`)
  }
  lines.push(`  #block(width: 100%, height: ${(plotH + 1.5).toFixed(1)}cm, inset: 0pt, stroke: none)[`)
  lines.push(`    #place(top + left, dx: 2.5cm, dy: 0.5cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (0pt, ${plotH}cm))]`)
  lines.push(`    #place(top + left, dx: 2.5cm, dy: ${baseline.toFixed(2)}cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (${plotW}cm, 0pt))]`)

  for (let i = 0; i <= 4; i++) {
    const y = 0.5 + i * (plotH / 4)
    const value = Math.max(minValue, Math.min(maxValue, (upper - (range * i) / 4) * scale))
    lines.push(`    #place(top + left, dx: 2.5cm, dy: ${y.toFixed(2)}cm)[#line(stroke: 0.3pt + luma(220), end: (${plotW}cm, 0pt))]`)
    lines.push(`    #place(top + left, dx: 2.2cm, dy: ${(y - 0.12).toFixed(2)}cm)[#text(size: 7pt, fill: luma(140))[${Number.isInteger(value) ? value : value.toFixed(1)}]]`)
  }
  for (let i = 0; i < labels.length; i++) {
    const groupX = 2.5 + i * groupW
    for (let j = 0; j < datasets.length; j++) {
      const value = datasets[j].data[i] ?? 0
      const barHeight = Math.max((Math.abs(value / scale) / range) * plotH, value === 0 ? 0.02 : 0.05)
      const x = groupX + groupW * 0.15 + j * barW
      const y = value >= 0 ? baseline - barHeight : baseline
      lines.push(`    #place(top + left, dx: ${x.toFixed(2)}cm, dy: ${y.toFixed(2)}cm)[`)
      lines.push(`      #rect(fill: ${colors[j]}, width: ${(barW * 0.85).toFixed(2)}cm, height: ${barHeight.toFixed(2)}cm, stroke: none, radius: ${radius.toFixed(2)}pt)`)
      if (showValues) lines.push(`      #place(top + left, dx: 0pt, dy: ${value >= 0 ? "-10pt" : `${(barHeight * 28.3465 + 2).toFixed(1)}pt`})[#text(size: 6pt)[${value}]]`)
      lines.push(`    ]`)
    }
    const labelX = 2.5 + i * groupW + groupW * 0.5
    lines.push(`    #place(top + left, dx: ${(labelX - 0.5).toFixed(2)}cm, dy: ${(0.5 + plotH + 0.3).toFixed(2)}cm)[#text(size: 7pt, fill: luma(120))${typstWriter.label(labels[i])}]`)
  }
  if (datasets.length > 1) {
    const itemsPerRow = 3
    for (let index = 0; index < datasets.length; index++) {
      const col = index % itemsPerRow
      const row = Math.floor(index / itemsPerRow)
      const x = 2.5 + col * 3.8
      const y = 0.1 + row * 0.4
      lines.push(`    #place(top + left, dx: ${x.toFixed(1)}cm, dy: ${y.toFixed(2)}cm)[#box(baseline: 20%)[#rect(fill: ${colors[index]}, width: 0.25cm, height: 0.25cm, stroke: none, radius: 0.5pt)] #text(size: 7pt, fill: luma(120))${typstWriter.label(datasets[index].label)}]`)
    }
  }
  lines.push(`  ]`)
  lines.push(`]`)
  const chart = lines.join("\n")
  const caption = captionText(record.caption, ctx)
  const content = caption
    ? `#figure(\n  [${chart.replace(/\n/g, "\n  ")}],\n  caption: [${caption}],\n  supplement: [Figure],\n)`
    : chart
  return `#block(width: 100%, breakable: false)[\n  ${content.replace(/\n/g, "\n  ")}\n]`
}
