import { colord, extend } from "colord"
import namesPlugin from "colord/plugins/names"

extend([namesPlugin])

/** Normalise a CSS colour (name, hex, rgb/rgba, hsl/hsla) to lowercase #rgb, #rrggbb or #rrggbbaa. */
export function normalizeColor(c?: string | null): string | undefined {
  if (!c || typeof c !== "string") return undefined
  const trimmed = c.trim()
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) return trimmed.toLowerCase()
  const parsed = colord(trimmed)
  return parsed.isValid() ? parsed.toHex() : undefined
}
