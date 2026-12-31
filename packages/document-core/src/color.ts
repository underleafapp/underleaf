import { colord, extend } from "colord"
import a11yPlugin from "colord/plugins/a11y"
import mixPlugin from "colord/plugins/mix"
import modelConstants from "./model-constants.json"

extend([a11yPlugin, mixPlugin])

/** Hex color math for themes: WCAG contrast and mixing. */

export function expandHex(hex: string): string {
  const parsed = colord(hex.trim())
  return parsed.isValid() ? parsed.toHex() : hex.trim().toLowerCase()
}

/** WCAG contrast ratio between two hex colors (1–21). */
export function contrastRatio(a: string, b: string): number {
  return colord(a).contrast(b)
}

/** Links and accented headings must read on the page: WCAG's 3:1 for large text and UI. */
export const MIN_ACCENT_CONTRAST = modelConstants.minAccentContrast

export function mix(hex: string, other: string, amount: number): string {
  return colord(hex).mix(other, amount).toHex()
}
