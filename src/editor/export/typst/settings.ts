import { escapeTypstString, normalizeColor } from "@/lib/templates/escape-typst"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "@/lib/fonts"

export type PublishingMargin = "compact" | "normal" | "wide"

const PAPER_SIZES: Record<string, { width: number; height: number }> = {
  a4: { width: 210, height: 297 },
  "us-letter": { width: 215.9, height: 279.4 },
  legal: { width: 215.9, height: 355.6 },
  a3: { width: 297, height: 420 },
  a5: { width: 148, height: 210 },
  b5: { width: 176, height: 250 },
}

const MARGIN_VALUES: Record<PublishingMargin, number> = { compact: 15, normal: 25, wide: 35 }

function parseCm(value: string | undefined, fallback = 25): number {
  if (!value) return fallback
  const number = Number.parseFloat(value.replace(",", ".").replace(/cm$/i, "").trim())
  return Number.isFinite(number) && number >= 0 ? number * 10 : fallback
}

export function getContentArea(options?: {
  paperSize?: string
  margin?: PublishingMargin
  customMargins?: { top?: string; bottom?: string; left?: string; right?: string }
}): { width: number; height: number } {
  const paper = PAPER_SIZES[options?.paperSize || "a4"] ?? PAPER_SIZES.a4
  const margin = MARGIN_VALUES[options?.margin || "normal"] ?? MARGIN_VALUES.normal
  if (options?.customMargins) {
    return {
      width: Math.max(0, paper.width - parseCm(options.customMargins.left, margin) - parseCm(options.customMargins.right, margin)),
      height: Math.max(0, paper.height - parseCm(options.customMargins.top, margin) - parseCm(options.customMargins.bottom, margin)),
    }
  }
  return { width: paper.width - 2 * margin, height: paper.height - 2 * margin }
}

export function applyBlockFont(output: string, fontFamily?: string): string {
  const family = resolveFontFamily(fontFamily)
  return family
    ? `#block[\n  #set text(font: "${escapeTypstString(family)}")\n  ${output.replace(/\n/g, "\n  ")}\n]`
    : output
}

export function resolveDocumentFont(fontFamily: unknown): string {
  return resolveFontFamily(typeof fontFamily === "string" ? fontFamily : undefined) ?? DEFAULT_FONT_FAMILY
}

export function normalizePublishingColor(color: unknown): string | null {
  return typeof color === "string" ? normalizeColor(color) ?? null : null
}
