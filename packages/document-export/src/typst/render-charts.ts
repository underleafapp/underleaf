import type { TElement } from "platejs"
import { normalizeChartData } from "../chart-model"
import { chartHasData, renderChartSvg } from "../chart-svg"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "../fonts"
import { addDiagnostic, alignContent, captionText, hasConfiguredValue } from "./render-common"
import { referenceLabel } from "./render-references"
import type { ChartNode } from "./node-types"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"

/**
 * Every chart kind is drawn by the shared SVG renderer and embedded as vector
 * art, so the PDF matches the editor preview exactly. Labels use the
 * document's own font through Typst's SVG text support.
 */
export function renderBarChart(node: TElement, ctx: TypstRenderContext): string {
  const record = node as ChartNode
  const model = normalizeChartData(record)
  for (const index of model.invalidColorIndexes) {
    if (index < model.datasets.length) addDiagnostic(ctx, "Invalid chart color was ignored.")
  }
  if (!chartHasData(model)) {
    addDiagnostic(ctx, "Empty chart rendered as a visible placeholder.")
    return `#text(fill: luma(115))[Empty chart]`
  }
  const fontFamily = resolveFontFamily(ctx.options.publishing?.fontFamily) ?? DEFAULT_FONT_FAMILY
  const { svg } = renderChartSvg(record, { fontFamily })
  if (hasConfiguredValue(record.width) && typstWriter.length(record.width) === "100%" && record.width !== "100%") addDiagnostic(ctx, "Invalid chart width was ignored.")
  const width = typstWriter.length(typeof record.width === "number" ? `${record.width * 0.75}pt` : record.width)
  const image = `image(bytes("${typstWriter.string(svg)}"), format: "svg", width: ${width}, alt: "${typstWriter.string(model.title || "Chart")}")`
  const caption = captionText(record.caption, ctx)
  const label = referenceLabel(node, ctx)
  const content = caption || label
    ? `#figure(\n  ${image},\n${caption ? `  caption: [${caption}],\n` : ""}  supplement: [Figure],\n)${label}`
    : `#${image}`
  return `#block(width: 100%, breakable: false)[\n  ${alignContent(content, record.align ?? "center").replace(/\n/g, "\n  ")}\n]`
}
