/** Saved widths are proportions; a table without them follows its content. */
export function tableColumnFractions(
  sizes: readonly (number | null | undefined)[],
  count: number,
): number[] {
  const widths = Array.from({ length: count }, (_, index) => {
    const size = sizes[index]
    return typeof size === "number" && Number.isFinite(size) && size > 0 ? size : 0
  })
  if (!widths.some(Boolean)) return []

  // Pasting more columns can leave only the original widths in the document.
  const weights = widths.map(width => width || 120)
  const total = weights.reduce((sum, width) => sum + width, 0)
  return weights.map(width => width / total)
}
