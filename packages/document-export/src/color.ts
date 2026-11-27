/** Normalise a CSS colour (name, hex, rgb/rgba) to lowercase #rrggbb or #rrggbbaa. */
export function normalizeColor(c?: string | null): string | undefined {
  if (!c || typeof c !== "string") return undefined
  const names: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', purple: '#800080', fuchsia: '#ff00ff', lime: '#00ff00', olive: '#808000', navy: '#000080', teal: '#008080', aqua: '#00ffff', transparent: '#00000000' }
  if (Object.hasOwn(names, c.trim().toLowerCase())) return names[c.trim().toLowerCase()]
  const hex = c.trim().replace(/^#/, "")
  if (/^[0-9a-fA-F]{3}$/.test(hex)) return `#${hex.toLowerCase()}`
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return `#${hex.toLowerCase()}`
  if (/^[0-9a-fA-F]{8}$/.test(hex)) return `#${hex.toLowerCase()}`
  const rgba = c.trim().match(/^rgba?\(\s*(-?[\d.]+)(%?)\s*,\s*(-?[\d.]+)(%?)\s*,\s*(-?[\d.]+)(%?)(?:\s*,\s*(-?[\d.]+)(%?))?\s*\)$/i)
  if (rgba) {
    const channels = [1, 3, 5].map(i => Math.round(Number(rgba[i]) * (rgba[i + 1] ? 2.55 : 1)))
    const alpha = rgba[7] === undefined ? 1 : Number(rgba[7]) / (rgba[8] ? 100 : 1)
    if (channels.some(n => !Number.isFinite(n) || n < 0 || n > 255) || alpha < 0 || alpha > 1) return undefined
    const bytes = [...channels, ...(alpha < 1 ? [Math.round(alpha * 255)] : [])]
    return `#${bytes.map(n => n.toString(16).padStart(2, "0")).join("")}`
  }
  return undefined
}
