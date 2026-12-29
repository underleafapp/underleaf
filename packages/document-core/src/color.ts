import modelConstants from "./model-constants.json"

/** Hex color math for themes: WCAG contrast and mixing. */

export function expandHex(hex: string): string {
  const value = hex.trim().toLowerCase()
  return value.length === 4 ? `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}` : value
}

function luminance(hex: string): number {
  const value = expandHex(hex)
  const channel = (offset: number) => {
    const c = Number.parseInt(value.slice(offset, offset + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

/** WCAG contrast ratio between two hex colors (1–21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Links and accented headings must read on the page: WCAG's 3:1 for large text and UI. */
export const MIN_ACCENT_CONTRAST = modelConstants.minAccentContrast

export function mix(hex: string, other: string, amount: number): string {
  const a = expandHex(hex)
  const b = expandHex(other)
  const out = [1, 3, 5].map((offset) => {
    const x = Number.parseInt(a.slice(offset, offset + 2), 16)
    const y = Number.parseInt(b.slice(offset, offset + 2), 16)
    return Math.round(x + (y - x) * amount).toString(16).padStart(2, "0")
  })
  return `#${out.join("")}`
}
