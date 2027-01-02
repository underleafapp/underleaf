/**
 * DOM-independent table sizing policy.
 *
 * Values in this module are CSS pixels. Keeping the policy here means resize
 * math can be checked without a Plate editor, table element, or browser.
 */

export const TABLE_CONTROL_COLUMN_WIDTH = 8
export const TABLE_DEFERRED_COLUMN_RESIZE_CELL_COUNT = 1200
export const TABLE_MULTI_SELECTION_TOOLBAR_DELAY_MS = 150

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

export function shouldDeferTableColumnResize(
  columnCount: number,
  rowCount: number,
  threshold = TABLE_DEFERRED_COLUMN_RESIZE_CELL_COUNT,
): boolean {
  return columnCount * rowCount > threshold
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
  const currentWidth = clampTableLength(roundTableSizeToStep(currentInitial + delta, step), {
    max: nextInitial === undefined ? undefined : Math.max(currentInitial, complement(minColumnWidth)),
    min: Math.min(currentInitial, minColumnWidth),
  })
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
  const marginLeft = clampTableLength(roundTableSizeToStep(initialMarginLeft + delta, step), {
    max: Math.max(initialMarginLeft, complement(minColumnWidth)),
    min: 0,
  })
  return { marginLeft, columnWidth: complement(marginLeft) }
}

/**
 * Give narrow columns room for their longest unbreakable word by borrowing
 * proportionally from wider columns so the table preserves its total width.
 */
export function fitColumnWidths(widths: readonly number[], minimums: readonly number[]): number[] {
  if (widths.length === 0 || minimums.length === 0) return [...widths]
  const floors = widths.map((width, index) => (width > 0 ? Math.max(0, minimums[index] ?? 0) : 0))
  const needs = widths.map((width, index) => Math.max(0, floors[index]! - width))
  const deficit = needs.reduce((sum, value) => sum + value, 0)
  if (deficit <= 0) return [...widths]
  const surpluses = widths.map((width, index) => Math.max(0, width - floors[index]!))
  const totalSurplus = surpluses.reduce((sum, value) => sum + value, 0)
  if (totalSurplus <= 0) return [...widths]
  const grantRatio = Math.min(1, totalSurplus / deficit)
  const takeRatio = Math.min(1, deficit / totalSurplus)
  return widths.map((width, index) => (
    needs[index]! > 0 ? width + needs[index]! * grantRatio : width - surpluses[index]! * takeRatio
  ))
}
