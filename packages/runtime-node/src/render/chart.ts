import { createCanvas, GlobalFonts } from "@napi-rs/canvas"
import { resolve } from "node:path"
import { FONT_CATALOG, resolveFontFamily } from "@underleaf/document-export/fonts"
import { chartColor, normalizeChartData } from "@underleaf/document-export/chart-model"
import { RuntimeError } from "../errors"

const CHART_HEIGHT = 380
const MAX_CHART_WIDTH = 8_192
const registeredFonts = new Set<string>()

function registerFont(fontDirectory: string, familyName: string): void {
  const family = FONT_CATALOG.find((item) => item.family === familyName)
  if (!family) throw new RuntimeError("CAPABILITY_UNAVAILABLE", `Chart font ${familyName} is not in the pinned font catalog.`)
  const path = resolve(fontDirectory, family.files.regular.replace(/^\/fonts\//, ""))
  const key = `${path}\0${familyName}`
  if (registeredFonts.has(key)) return
  if (!GlobalFonts.registerFromPath(path, familyName)) {
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", `The pinned chart font ${familyName} could not be loaded.`)
  }
  registeredFonts.add(key)
}

function chartDimensions(labelCount: number): { width: number; plotWidth: number } {
  const width = Math.min(MAX_CHART_WIDTH, Math.max(720, labelCount * 68 + 128))
  return { width, plotWidth: Math.max(1, width - 120) }
}

/** Render an accessible bar chart using the same normalized model and palette as the editor and Typst. */
export function renderChartPng(
  element: Record<string, unknown>,
  fontDirectory: string,
  requestedFontFamily?: string,
): Uint8Array | undefined {
  const chart = normalizeChartData(element)
  if (chart.labels.length === 0 || chart.datasets.length === 0) return undefined
  const fontFamily = resolveFontFamily(requestedFontFamily) ?? resolveFontFamily("source-serif-4")
  if (!fontFamily) throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The pinned chart font could not be resolved.")
  registerFont(fontDirectory, fontFamily)

  const { width, plotWidth } = chartDimensions(chart.labels.length)
  const canvas = createCanvas(width, CHART_HEIGHT)
  const context = canvas.getContext("2d")
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, width, CHART_HEIGHT)

  const left = 64
  const right = 24
  const top = chart.title ? 56 : 28
  const bottom = CHART_HEIGHT - 88
  const plotHeight = bottom - top
  const values = chart.datasets.flatMap((dataset) => dataset.data)
  const minimum = Math.min(0, ...values)
  const maximum = Math.max(0, ...values)
  const span = maximum - minimum || 1
  const zeroY = top + (maximum / span) * plotHeight
  const categoryWidth = plotWidth / chart.labels.length
  const seriesCount = chart.datasets.length
  const barWidth = Math.max(1, Math.min(28, categoryWidth / (seriesCount + 1) * 0.82))
  const showValues = element.showValues === true || element.showValueLabels === true

  context.fillStyle = "#172033"
  context.font = `bold 18px "${fontFamily}"`
  if (chart.title) context.fillText(chart.title, left, 31, Math.max(1, width - left - right))
  context.strokeStyle = "#cbd5e1"
  context.lineWidth = 1
  context.beginPath()
  context.moveTo(left, zeroY)
  context.lineTo(width - right, zeroY)
  context.stroke()
  context.textAlign = "center"
  context.textBaseline = "top"
  context.font = `12px "${fontFamily}"`

  for (let category = 0; category < chart.labels.length; category += 1) {
    const groupCenter = left + (category + 0.5) * categoryWidth
    for (let series = 0; series < seriesCount; series += 1) {
      const dataset = chart.datasets[series]
      if (!dataset) continue
      const value = dataset.data[category] ?? 0
      const barHeight = Math.abs(value / span) * plotHeight
      const x = groupCenter + (series - (seriesCount - 1) / 2) * barWidth - barWidth / 2
      const y = value >= 0 ? zeroY - barHeight : zeroY
      context.fillStyle = chartColor(dataset, series)
      context.fillRect(x, y, barWidth, Math.max(1, barHeight))
      if (showValues) {
        context.fillStyle = "#334155"
        context.fillText(String(value), x + barWidth / 2, value >= 0 ? Math.max(top, y - 15) : y + barHeight + 2)
      }
    }
    context.fillStyle = "#334155"
    context.fillText(chart.labels[category] ?? "", groupCenter, bottom + 12, Math.max(1, categoryWidth - 4))
  }

  const legendY = CHART_HEIGHT - 24
  context.textAlign = "left"
  context.textBaseline = "middle"
  let legendX = left
  for (let index = 0; index < chart.datasets.length; index += 1) {
    const dataset = chart.datasets[index]
    if (!dataset) continue
    context.fillStyle = chartColor(dataset, index)
    context.fillRect(legendX, legendY - 5, 10, 10)
    context.fillStyle = "#334155"
    const label = dataset.label || "Series"
    context.fillText(label, legendX + 15, legendY)
    legendX += Math.min(250, context.measureText(label).width + 34)
    if (legendX >= width - 80) break
  }

  const bytes = Uint8Array.from(canvas.toBuffer("image/png"))
  canvas.width = 0
  canvas.height = 0
  return bytes
}
