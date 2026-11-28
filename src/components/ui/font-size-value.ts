/** Font controls display CSS pixels; preserve fractional sizes and reject junk. */
export function parseFontSizeInput(value: string): number | undefined {
  if (!/^\d+(?:\.\d+)?(?:px)?$/.test(value.trim())) return
  const size = Number.parseFloat(value)
  return Number.isFinite(size) && size >= 1 && size <= 100 ? size : undefined
}

export function fontSizePixels(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : undefined
  if (typeof value !== 'string') return
  const match = /^(\d+(?:\.\d+)?)(px|pt|rem|em)?$/.exec(value.trim())
  if (!match) return
  const size = Number(match[1]) * (match[2] === 'pt' ? 4 / 3 : match[2] === 'rem' || match[2] === 'em' ? 16 : 1)
  return size > 0 && Number.isFinite(size) ? size : undefined
}
