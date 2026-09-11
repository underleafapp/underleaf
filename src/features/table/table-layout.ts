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
  if (columnSizes.length > 0) {
    return columnSizes.map((size) => size || fallback)
  }
  return Array.from({ length: Math.max(0, columnCount) }, () => fallback)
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
