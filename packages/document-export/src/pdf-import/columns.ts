import { lineWidth, median, type RawLine } from "./line-model"

/**
 * Multi-column reordering for the deterministic engine.
 *
 * Lines are assigned to columns by their horizontal center. A line spanning
 * most of the page width (a heading, a full-width table) is a "separator":
 * it is emitted at its y-position, with all lines above it emitted in
 * column order before it. This approximates reading order for common
 * "heading above two columns" layouts without attempting true reflow.
 *
 * Everything here is pure; page units match the caller's coordinate space.
 */

export interface ReorderOptions {
  /** Minimum width ratio for a line to count as a full-width separator. */
  separatorRatio?: number
  /** Minimum page-width gap between column centers to count as a split. */
  columnGapRatio?: number
  /** Minimum lines per column for the split to be trusted. */
  minLinesPerColumn?: number
}

const DEFAULT_SEPARATOR_RATIO = 0.7
const DEFAULT_COLUMN_GAP_RATIO = 0.18
const DEFAULT_MIN_LINES_PER_COLUMN = 2

function clusterColumns(lines: RawLine[], pageWidth: number, minLines: number, gapRatio: number): RawLine[][] | null {
  const centers = lines
    .map((line) => ({ line, center: (line.minX + line.maxX) / 2 }))
    .sort((a, b) => a.center - b.center)

  // Greedy clustering: start a new column when the center gap is large
  // relative to the page width. Conservative threshold avoids splitting
  // ordinary indented paragraphs.
  const clusters: RawLine[][] = []
  let current: RawLine[] = []
  let prevCenter: number | null = null
  for (const { line, center } of centers) {
    if (prevCenter !== null && center - prevCenter > pageWidth * gapRatio) {
      clusters.push(current)
      current = []
    }
    current.push(line)
    prevCenter = center
  }
  if (current.length > 0) clusters.push(current)

  // Columns are only trusted when EVERY side clears the minimum-line bar;
  // a partial merge would misorder the whole page.
  if (clusters.length > 1 && clusters.some((c) => c.length < minLines)) return null
  return clusters
}

function isMostlyRtl(lines: RawLine[]): boolean {
  const rtl = lines.filter((line) => line.direction === "rtl").length
  const directional = lines.filter((line) => line.direction === "rtl" || line.direction === "ltr").length
  return directional > 0 && rtl > directional / 2
}

function toReadingOrder(lines: RawLine[], pageWidth: number, options: Required<ReorderOptions>): RawLine[] {
  const separatorRatio = options.separatorRatio
  const minLines = options.minLinesPerColumn
  const gapRatio = options.columnGapRatio

  const separators = lines
    .filter((line) => lineWidth(line) > pageWidth * separatorRatio)
    .sort((a, b) => a.y - b.y)

  if (separators.length === 0) {
    const columns = clusterColumns(lines, pageWidth, minLines, gapRatio)
    if (columns === null || columns.length <= 1) return lines
    const ordered: RawLine[] = []
    const columnsInReadingOrder = isMostlyRtl(lines) ? [...columns].reverse() : columns
    for (const column of columnsInReadingOrder) {
      column.sort((a, b) => a.y - b.y)
      ordered.push(...column)
    }
    return ordered
  }

  const result: RawLine[] = []
  const separatorsSorted = [...separators].sort((a, b) => a.y - b.y)
  const separatorSet = new Set(separators)
  let cursor = 0

  const emitSection = (fromY: number, toY: number): void => {
    const section = lines.filter(
      (line) => line.y >= fromY && line.y < toY && !separatorSet.has(line),
    )
    if (section.length === 0) return
    const columns = clusterColumns(section, pageWidth, minLines, gapRatio)
    if (columns === null || columns.length <= 1) {
      section.sort((a, b) => a.y - b.y)
      result.push(...section)
      return
    }
    const columnsInReadingOrder = isMostlyRtl(section) ? [...columns].reverse() : columns
    for (const column of columnsInReadingOrder) {
      column.sort((a, b) => a.y - b.y)
      result.push(...column)
    }
  }

  for (const separator of separatorsSorted) {
    emitSection(cursor, separator.y)
    result.push(separator)
    cursor = separator.y
  }
  emitSection(cursor, Number.POSITIVE_INFINITY)
  return result
}

/**
 * Reorder lines into approximate reading order, handling common 2- and
 * 3-column layouts. Returns the input order unchanged when the page looks
 * single-column.
 */
export function reorderByColumns(lines: RawLine[], pageWidth: number, options?: ReorderOptions): RawLine[] {
  const opts: Required<ReorderOptions> = {
    separatorRatio: options?.separatorRatio ?? DEFAULT_SEPARATOR_RATIO,
    columnGapRatio: options?.columnGapRatio ?? DEFAULT_COLUMN_GAP_RATIO,
    minLinesPerColumn: options?.minLinesPerColumn ?? DEFAULT_MIN_LINES_PER_COLUMN,
  }

  // Column splitting needs a minimum line count to be trustworthy, but
  // separator placement is meaningful on any page.
  const hasSeparators = lines.some((line) => lineWidth(line) > pageWidth * opts.separatorRatio)
  if (lines.length < 6 && !hasSeparators) return lines

  const widths = lines.map(lineWidth)
  const medianWidth = median(widths)
  // Full-page scans / title pages have no column structure worth splitting.
  if (medianWidth > pageWidth * 0.6 && !hasSeparators) return lines

  return toReadingOrder(lines, pageWidth, opts)
}
