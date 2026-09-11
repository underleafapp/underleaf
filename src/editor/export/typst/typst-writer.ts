import {
  escapeTypst,
  escapeTypstString,
  normalizeColor,
  normalizeTypstUrl,
  sanitizeTypstText,
  typstStr,
} from "@/lib/templates/escape-typst"

/**
 * The small value-encoding boundary shared by Typst renderers. Keeping these
 * conversions together makes it harder for a new renderer to interpolate raw
 * editor data into Typst source accidentally.
 */
export const typstWriter = {
  text(value: unknown): string {
    return escapeTypst(typeof value === "string" ? value : String(value ?? ""))
  },
  string(value: unknown): string {
    return escapeTypstString(typeof value === "string" ? value : String(value ?? ""))
  },
  color(value: unknown): string | undefined {
    return normalizeColor(typeof value === "string" ? value : undefined)
  },
  url(value: unknown): string | undefined {
    return normalizeTypstUrl(value)
  },
  raw(value: unknown): string {
    return sanitizeTypstText(typeof value === "string" ? value : String(value ?? ""))
  },
  label(value: unknown): string {
    return typstStr(typeof value === "string" ? value : String(value ?? ""))
  },
  length(value: unknown, fallback: string = "100%"): string {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return `${Math.min(value, 1200)}pt`
    if (typeof value !== "string") return fallback
    const length = value.trim()
    const numeric = Number(length)
    if (Number.isFinite(numeric) && numeric > 0) return `${Math.min(numeric, 1200)}pt`
    const match = length.match(/^(\d+(?:\.\d+)?)(%|pt|px|cm|mm|in|em)$/)
    if (!match) return fallback
    return match[2] === "px"
      ? `${(Number(match[1]) * 0.75).toFixed(2).replace(/\.00$/, "")}pt`
      : length
  },
  mediaPath(value: unknown): string {
    return escapeTypstString(typeof value === "string" ? value : "")
  },
}

export type TypstWriter = typeof typstWriter
