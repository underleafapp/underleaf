/**
 * Side-by-side blocks (`column_group` with `column` children). A column's stored `width` is a
 * percentage of the row, but the row also has gaps between its columns, so the width is used as
 * a share of the space left after the gaps (a flex grow factor) rather than as a CSS width.
 * Shares always add up to the text width, whatever the gap and however many columns there are,
 * and the editor, the print view and the static renderers all lay a row out the same way.
 */

/** The space between two columns, in the page's em. */
export const COLUMN_GAP = "1.5em"

const PERCENT = /^(\d{1,3}(?:\.\d+)?)%$/

/** A column's share of its row: its stored percentage, or an equal share when it has none. */
export function columnShare(width: unknown): number {
  const match = typeof width === "string" ? PERCENT.exec(width.trim()) : null
  const value = match ? Number(match[1]) : Number.NaN
  return Number.isFinite(value) && value > 0 ? value : 1
}

/** The flex style for one column. `min-width: 0` lets long words and wide content wrap. */
export function columnFlexStyle(width: unknown): { flex: string; minWidth: number } {
  return { flex: `${columnShare(width)} 1 0%`, minWidth: 0 }
}

export interface ColumnLayout {
  /** What the layout menu shows. */
  label: string
  widths: readonly string[]
}

/** The layouts the editor offers. Two even columns come first: it is what a new block starts as. */
export const COLUMN_LAYOUTS: readonly ColumnLayout[] = [
  { label: "Two even columns", widths: ["50%", "50%"] },
  { label: "Wide left", widths: ["66.67%", "33.33%"] },
  { label: "Wide right", widths: ["33.33%", "66.67%"] },
  { label: "Three even columns", widths: ["33.33%", "33.33%", "33.33%"] },
]

/** The layout a row currently matches, by its columns' shares; undefined for any other mix. */
export function matchColumnLayout(widths: readonly unknown[]): ColumnLayout | undefined {
  const shares = widths.map(columnShare)
  const total = shares.reduce((sum, share) => sum + share, 0)
  return COLUMN_LAYOUTS.find((layout) => {
    if (layout.widths.length !== shares.length) return false
    const target = layout.widths.map(columnShare)
    const targetTotal = target.reduce((sum, share) => sum + share, 0)
    return shares.every((share, i) => Math.abs(share / total - target[i]! / targetTotal) < 0.02)
  })
}
