import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "../fonts"
import { typstWriter } from "./typst-writer"

export { getContentArea, type PublishingMargin } from "../page-geometry"

export function applyBlockFont(output: string, fontFamily?: string): string {
  const family = resolveFontFamily(fontFamily)
  return family
    ? `#block[\n  #set text(font: "${typstWriter.string(family)}")\n  ${output.replace(/\n/g, "\n  ")}\n]`
    : output
}

export function resolveDocumentFont(fontFamily: unknown): string {
  return resolveFontFamily(typeof fontFamily === "string" ? fontFamily : undefined) ?? DEFAULT_FONT_FAMILY
}

export function normalizePublishingColor(color: unknown): string | null {
  return typstWriter.color(color) ?? null
}
