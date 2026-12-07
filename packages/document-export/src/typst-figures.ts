import { resolveTheme } from "@underleaf/document-core/theme"
import { normalizeChartData } from "./chart-model"
import { chartHasData, chartThemeOf, renderChartSvg } from "./chart-svg"
import { renderPlotSvg } from "./function-plot-svg"
import { renderTerminalSvg } from "./terminal-svg"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "./fonts"

/**
 * Charts and function graphs as SVG, keyed by node id, in the document's look.
 * The Typst engine (`crates/underleaf-typst`) places these as figures; it does
 * not draw charts itself. Shared by the editor and the CLI so both print the
 * same figures.
 */
export function chartFigures(content: readonly unknown[], publishing: Parameters<typeof resolveTheme>[0]): Record<string, string> {
  const theme = resolveTheme(publishing)
  const look = { fontFamily: resolveFontFamily(theme.bodyFamily) ?? DEFAULT_FONT_FAMILY, theme: chartThemeOf(theme) }
  const figures: Record<string, string> = {}
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(visit); return }
    if (!value || typeof value !== "object") return
    const node = value as Record<string, unknown>
    if (typeof node.id === "string") {
      if (node.type === "barchart" && chartHasData(normalizeChartData(node))) figures[node.id] = renderChartSvg(node, look).svg
      if (node.type === "terminal") figures[node.id] = renderTerminalSvg(node).svg
      if (node.type === "plot") figures[node.id] = renderPlotSvg(node, look).svg
    }
    if (Array.isArray(node.children)) visit(node.children)
  }
  visit(content)
  return figures
}
