import type { ChartTheme, Svg } from "./chart-svg"
import type { ChartModel } from "./chart-model"

/** Short series can carry their own labels. Keep the full plot for signed data,
 * explicit axes, legends, and labels that would collide at column width. */
export function comparisonBars(svg: Svg, model: ChartModel, element: Record<string, unknown>, theme: ChartTheme, color?: string) {
  const { chartType, datasets, labels } = model
  const horizontal = chartType === "horizontalBar"
  if (!color || (!horizontal && chartType !== "bar") || datasets.length !== 1 ||
      !(theme.compactBars || (model.showValues && !model.showGrid)) ||
      model.title || model.xAxisLabel || model.yAxisLabel || model.showLegend ||
      element.showGrid === true || element.showValues === false || element.showValueLabels === false ||
      element.barRadius !== undefined || element.barRoundness !== undefined ||
      labels.length < 2 || labels.length > 4) return
  const data = datasets[0]!.data
  const width = 360
  const slot = width / labels.length
  const space = horizontal ? 330 : slot - 8
  if (data.some((value, i) => {
    const numberWidth = String(value).length * 12
    // Allow for narrow letters and punctuation without treating CJK or wide
    // capitals as half-width. A pair like "April" / "May (pilot)" fits.
    const em = Array.from(labels[i]!).reduce((sum, char) =>
      sum + (/[ .,'()ilI]/.test(char) ? 0.48 : /[a-z0-9]/.test(char) ? 0.8 : 1.1), 0)
    const labelWidth = em * (horizontal ? 18 : 15)
    return value < 0 || (horizontal ? numberWidth + labelWidth : Math.max(numberWidth, labelWidth)) > space
  })) return
  const max = Math.max(...data) || 1
  labels.forEach((label, i) => {
    const value = data[i]!
    const fraction = value / max
    if (horizontal) {
      const y = i * 68
      svg.text(1, y + 23, label, { size: 18, fill: theme.ink })
      svg.text(width - 1, y + 23, String(value), { size: 19, fill: theme.ink, anchor: "end", weight: "600" })
      svg.rect(1, y + 36, (width - 2) * fraction, 14, color, Math.min(2, theme.radius))
    } else {
      const x = slot * (i + 0.5)
      const h = 105 * fraction
      svg.rect(x - 23, 136 - h, 46, h, color, Math.min(2, theme.radius))
      svg.text(x, 127 - h, String(value), { size: 16, fill: theme.ink, anchor: "middle", weight: "600" })
      svg.text(x, 159, label, { size: 15, fill: theme.ink, anchor: "middle" })
    }
  })
  return { width, height: horizontal ? labels.length * 68 : 170 }
}
