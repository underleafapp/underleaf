/** Sizes are shown and typed in points, as in the Format tab and in print. A CSS pixel is three quarters of one. */
export const MIN_POINTS = 1
export const MAX_POINTS = 96

/** What a person typed, in points. A number alone or with "pt"; junk and sizes out of range are refused. */
export function parsePointsInput(value: string): number | undefined {
  if (!/^\d+(?:\.\d+)?\s*(?:pt)?$/i.test(value.trim())) return
  const size = Number.parseFloat(value)
  return Number.isFinite(size) && size >= MIN_POINTS && size <= MAX_POINTS ? size : undefined
}

export function fontSizePixels(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : undefined
  if (typeof value !== 'string') return
  const match = /^(\d+(?:\.\d+)?)\s*(px|pt|rem|em)?$/i.exec(value.trim())
  if (!match) return
  const unit = match[2]?.toLowerCase()
  const size = Number(match[1]) * (unit === 'pt' ? 4 / 3 : unit === 'rem' || unit === 'em' ? 16 : 1)
  return size > 0 && Number.isFinite(size) ? size : undefined
}

/** Pixels as points, to the half point, as sizes are read. */
export function pointsOf(pixels: number): number {
  return Math.round(pixels * 0.75 * 2) / 2
}

/** One press of plus or minus: the next whole point from the size shown. */
export function stepPoints(points: number, direction: 1 | -1): number {
  const next = direction > 0 ? Math.floor(points) + 1 : Math.ceil(points) - 1
  return Math.min(MAX_POINTS, Math.max(MIN_POINTS, next))
}
