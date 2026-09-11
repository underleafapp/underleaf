import type { CommandContext, ThemeSource } from "../command-context.ts"

export const DEFAULT_ACCENT = "#0a84ff"
const ACCENT_HEX = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/**
 * Normalizes the value from systemPreferences.getAccentColor() (a hex
 * string, possibly with alpha) into a plain #RRGGBB color.
 */
export function normalizeAccentColor(input: unknown): string {
  if (typeof input !== "string") return DEFAULT_ACCENT
  const match = input.trim().match(ACCENT_HEX)
  if (!match) return DEFAULT_ACCENT
  let hex = match[1].toLowerCase()
  if (hex.length === 3) {
    hex = hex.split("").map((c) => c + c).join("")
  }
  if (hex.length === 8) {
    hex = hex.slice(0, 6)
  }
  return `#${hex}`
}

export function setNativeTheme(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const theme = args?.theme
  if (typeof theme !== "string" || !(["light", "dark", "system"] as const).includes(theme as ThemeSource)) {
    throw new Error('Missing or invalid "theme" argument (expected "light", "dark", or "system")')
  }
  ctx.theme.setThemeSource(theme as ThemeSource)
}

export function getAccentColor(ctx: CommandContext): string {
  return ctx.system.getAccentColor()
}
