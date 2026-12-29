/**
 * DOM-independent table sizing policy.
 *
 * Values in this module are CSS pixels. Keeping the policy here means resize
 * math can be checked without a Plate editor, table element, or browser.
 */

export const TABLE_CONTROL_COLUMN_WIDTH = 8
export const TABLE_DEFAULT_COLUMN_WIDTH = 120
export const TABLE_DEFERRED_COLUMN_RESIZE_CELL_COUNT = 1200
export const TABLE_MULTI_SELECTION_TOOLBAR_DELAY_MS = 150

/** Give prose a little more room inside cells without forcing equal widths. */
export function isProseTable<T extends object>(
  rows: readonly { children: readonly T[] }[], text: (cell: T) => string,
): boolean {
  const count = rows[0]?.children?.length ?? 0
  if (count < 2 || count > 4 || rows.length < 3 || rows.length > 60) return false
  const lengths = Array<number>(count).fill(0)
  for (const row of rows) {
    if (row.children?.length !== count) return false
    for (const [index, cell] of row.children.entries()) {
      if (("colSpan" in cell && cell.colSpan !== 1) || ("rowSpan" in cell && cell.rowSpan !== 1)) return false
      const value = text(cell).trim()
      if (/\S{21}/u.test(value)) return false
      lengths[index] = Math.max(lengths[index]!, value.length)
    }
  }
  return Math.min(...lengths) >= 60 && Math.max(...lengths) <= Math.min(...lengths) * 2.5
}

export interface TableColumnResizeResult {
  currentWidth: number
  nextWidth?: number
}

export interface TableMarginResizeResult {
  marginLeft: number
  columnWidth: number
}

export function roundTableSizeToStep(size: number, step?: number): number {
  return step ? Math.round(size / step) * step : size
}

export function clampTableLength(
  length: number,
  options: { min?: number; max?: number },
): number {
  let result = length
  if (options.min !== undefined) result = Math.max(result, options.min)
  if (options.max !== undefined) result = Math.min(result, options.max)
  return result
}

export function resolveTableColumnSizes(
  columnSizes: readonly (number | null | undefined)[],
  columnCount: number,
  fallback = TABLE_DEFAULT_COLUMN_WIDTH,
): number[] {
  // Pasting a wider rectangle can leave a table with only its original widths.
  const length = Math.max(columnSizes.length, columnCount)
  return Array.from({ length }, (_, index) => columnSizes[index] || fallback)
}

/**
 * Scale the stored column sizes so the table fills the width it has, as it
 * does in print: stored sizes are proportions, not page measurements.
 */
export function fitTableColumnSizes(columnSizes: readonly number[], available: number): number[] {
  const total = columnSizes.reduce((sum, size) => sum + size, 0)
  if (!(available > 0) || !(total > 0)) return [...columnSizes]
  return columnSizes.map((size) => (size / total) * available)
}

/**
 * Widen the columns that are narrower than their longest word, so no word is
 * cut in two, taking the room from the columns that have some to spare, each in
 * proportion to it. When the words need more than the table has, a table that
 * may scroll sideways gets the room they need and one on a page keeps its sizes.
 */
export function fitColumnsToWords(columnSizes: readonly number[], longestWords: readonly number[], mayScroll: boolean): number[] {
  const least = columnSizes.map((_, index) => longestWords[index] ?? 0)
  const total = columnSizes.reduce((sum, size) => sum + size, 0)
  if (least.reduce((sum, size) => sum + size, 0) > total) return mayScroll ? least.map((size, index) => size || columnSizes[index]!) : [...columnSizes]
  const missing = columnSizes.reduce((sum, size, index) => sum + Math.max(0, least[index]! - size), 0)
  if (missing <= 0) return [...columnSizes]
  const spare = columnSizes.reduce((sum, size, index) => sum + Math.max(0, size - least[index]!), 0)
  return columnSizes.map((size, index) => size < least[index]! ? least[index]! : size - ((size - least[index]!) / spare) * missing)
}

/** A table with no stored column sizes is laid out by its content, as print does. */
export function isAutoTableLayout(columnSizes: readonly (number | null | undefined)[]): boolean {
  return !columnSizes.some((size) => typeof size === "number" && size > 0)
}

/** Equal columns that fill `available`, for a table created in the editor. */
export function equalTableColumnSizes(columnCount: number, available: number): number[] {
  const width = available > 0 ? Math.floor(available / Math.max(1, columnCount)) : TABLE_DEFAULT_COLUMN_WIDTH
  return Array.from({ length: Math.max(0, columnCount) }, () => width)
}

export function shouldDeferTableColumnResize(
  columnCount: number,
  rowCount: number,
  threshold = TABLE_DEFERRED_COLUMN_RESIZE_CELL_COUNT,
): boolean {
  return columnCount * rowCount > threshold
}

export function tableWidth(columnSizes: readonly number[], controlColumnWidth: number): number {
  return columnSizes.reduce((total, size) => total + size, 0) + controlColumnWidth
}

export function tableColumnVariables(
  columnSizes: readonly number[],
): Record<string, string> {
  return Object.fromEntries(
    columnSizes.map((size, index) => [`--table-col-${index}`, `${size}px`]),
  )
}

export function columnBoundaryOffset(
  controlColumnWidth: number,
  columnSizes: readonly number[],
  columnIndex: number,
  currentWidth: number,
): number {
  return controlColumnWidth
    + columnSizes.slice(0, columnIndex).reduce((total, size) => total + size, 0)
    + currentWidth
}

export function calculateAdjacentColumnResize({
  currentInitial,
  nextInitial,
  delta,
  minColumnWidth,
  step,
}: {
  currentInitial: number
  nextInitial?: number
  delta: number
  minColumnWidth: number
  step?: number
}): TableColumnResizeResult {
  const complement = (width: number) => currentInitial + (nextInitial ?? 0) - width
  // Two columns already narrower than two minimums together have no room to trade:
  // clamping one to the minimum would shrink the other, against the drag.
  if (nextInitial !== undefined && nextInitial > 0 && complement(minColumnWidth) < minColumnWidth) {
    return { currentWidth: currentInitial, nextWidth: nextInitial }
  }
  const currentWidth = roundTableSizeToStep(
    clampTableLength(currentInitial + delta, {
      max: nextInitial ? complement(minColumnWidth) : undefined,
      min: minColumnWidth,
    }),
    step,
  )
  return {
    currentWidth,
    nextWidth: nextInitial ? complement(currentWidth) : undefined,
  }
}

export function calculateMarginResize({
  initialColumnWidth,
  initialMarginLeft,
  delta,
  minColumnWidth,
  step,
}: {
  initialColumnWidth: number
  initialMarginLeft: number
  delta: number
  minColumnWidth: number
  step?: number
}): TableMarginResizeResult {
  const complement = (width: number) => initialColumnWidth + initialMarginLeft - width
  const marginLeft = roundTableSizeToStep(
    clampTableLength(initialMarginLeft + delta, {
      max: complement(minColumnWidth),
      min: 0,
    }),
    step,
  )
  return { marginLeft, columnWidth: complement(marginLeft) }
}
