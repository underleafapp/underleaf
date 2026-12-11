/**
 * Pure line model for the deterministic PDF text-layer engine.
 *
 * pdfjs `getTextContent` items are glyph fragments; this module groups them
 * into visual lines and paragraphs. Everything here is DOM-free so it can be
 * unit-tested against synthetic fragment arrays.
 */

export interface RawFragment {
  text: string
  x: number
  y: number
  width: number
  height: number
  bold: boolean
  /** Font size in page units (from the text matrix scale). */
  size: number
  /** True when the glyph comes from a monospace font family. */
  monospace?: boolean
  /** Text direction reported by PDF.js. */
  dir?: "ltr" | "rtl" | "ttb"
  /** PDF.js marks the final text item on a hard source line with hasEOL. */
  hasEOL?: boolean
}

export interface RawLine {
  fragments: RawFragment[]
  /** Leftmost fragment edge. */
  minX: number
  /** Rightmost fragment edge. */
  maxX: number
  /** Baseline of the line (deepest fragment y). */
  y: number
  /** Fragments joined in reading order. */
  text: string
  /** Maximum fragment size on the line. */
  size: number
  /** True when any fragment is bold. */
  bold: boolean
  /** Dominant text direction for the line. */
  direction?: "ltr" | "rtl" | "ttb"
  /** True when one of the fragments ends a source text line. */
  hasEOL?: boolean
}

export interface BuildLinesOptions {
  /**
   * Maximum baseline gap, as a multiple of the line's larger fragment
   * height, for fragments to share a line. Generous so super/subscripts
   * (which ride a raised/lowered baseline) join their parent line.
   */
  yToleranceFactor?: number
}

const DEFAULT_Y_TOLERANCE_FACTOR = 0.9
/** Absolute floor for the x-gap that separates two lines on one baseline. */
const MIN_X_GAP = 8
/**
 * Fragments at most this large are "genuinely small" (super/subscripts), so
 * their baseline tolerance is sized against the dominant text on the line.
 * Larger pairs (e.g. heading vs body) stay strictly separated.
 */
const SMALL_FRAGMENT_MAX = 10

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function joinFragmentText(fragments: RawFragment[]): string {
  let out = ""
  let prevRight = -Infinity
  for (const frag of fragments) {
    const gap = frag.x - prevRight
    out += (gap > 2 && out !== "") ? ` ${frag.text}` : frag.text
    prevRight = frag.x + frag.width
  }
  return out
}

function lineDirection(fragments: RawFragment[]): "ltr" | "rtl" | "ttb" | undefined {
  const directions = fragments
    .map((fragment) => fragment.dir)
    .filter((direction): direction is "ltr" | "rtl" | "ttb" => Boolean(direction))
  if (directions.length === 0) return undefined
  const counts = new Map<"ltr" | "rtl" | "ttb", number>()
  for (const direction of directions) counts.set(direction, (counts.get(direction) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
}

interface Row {
  fragments: RawFragment[]
  /** Deepest baseline seen in the row so far. */
  y: number
  /** Maximum fragment size seen in the row so far. */
  size: number
}

function joinsRow(frag: RawFragment, row: Row, yToleranceFactor: number): boolean {
  const smaller = Math.min(row.size, frag.height)
  const larger = Math.max(row.size, frag.height)
  // Small super/subscripts can ride a noticeably different baseline, while
  // two ordinary lines with different heading/body sizes should remain
  // separate rows. Only genuinely small fragments get the generous,
  // larger-text-scaled tolerance.
  const isSmallFragment = smaller <= SMALL_FRAGMENT_MAX && smaller / larger < 0.75
  const baselineSize = isSmallFragment ? larger : smaller
  return Math.abs(frag.y - row.y) <= baselineSize * yToleranceFactor
}

function toLine(fragments: RawFragment[]): RawLine {
  const direction = lineDirection(fragments)
  const ordered = [...fragments]
  if (direction === "rtl") ordered.sort((a, b) => b.x - a.x)
  let minX = Infinity
  let maxX = -Infinity
  let y = -Infinity
  let size = -Infinity
  let bold = false
  let hasEOL = false
  for (const frag of fragments) {
    minX = Math.min(minX, frag.x)
    maxX = Math.max(maxX, frag.x + frag.width)
    // The deepest baseline wins — a superscript must not drag the line's
    // baseline up (that would skew edge-band and heading detection).
    y = Math.max(y, frag.y)
    size = Math.max(size, frag.size)
    bold = bold || frag.bold
    hasEOL = hasEOL || Boolean(frag.hasEOL)
  }
  return {
    fragments: ordered,
    minX,
    maxX,
    y,
    text: joinFragmentText(ordered),
    size,
    bold,
    direction,
    hasEOL,
  }
}

export function buildLines(fragments: RawFragment[], options?: BuildLinesOptions): RawLine[] {
  const yToleranceFactor = options?.yToleranceFactor ?? DEFAULT_Y_TOLERANCE_FACTOR

  const sorted = [...fragments].sort((a, b) => a.y - b.y || a.x - b.x)

  // Phase 1 — cluster fragments into visual rows by baseline proximity.
  // The generous small-fragment rule lets super/subscripts join their
  // parent row; everything else needs to sit within ~one line height.
  const rows: Row[] = []
  for (const frag of sorted) {
    const row = rows[rows.length - 1]
    if (row && joinsRow(frag, row, yToleranceFactor)) {
      row.fragments.push(frag)
      row.y = Math.max(row.y, frag.y)
      row.size = Math.max(row.size, frag.size)
    } else {
      rows.push({ fragments: [frag], y: frag.y, size: frag.size })
    }
  }

  // Median gap between row baselines: x-gaps comparable to it read as
  // column breaks rather than word spacing.
  const rowGaps: number[] = []
  for (let i = 1; i < rows.length; i++) {
    const gap = rows[i].y - rows[i - 1].y
    if (gap > 0) rowGaps.push(gap)
  }
  const leading = median(rowGaps)

  // Phase 2 — split each row into lines at column-scale x-gaps. On
  // multi-row pages a gap of about half the leading already indicates a
  // second column; a lone row (title/formula lines) only breaks at gaps
  // comparable to three quarters of its own span.
  const multiRow = rows.length > 1 && leading > 0
  const intraRowGaps: number[] = []
  const lines: RawLine[] = []
  for (const row of rows) {
    const frags = [...row.fragments].sort((a, b) => a.x - b.x)
    const span = frags[frags.length - 1].x + frags[frags.length - 1].width - frags[0].x
    const threshold = multiRow ? Math.max(MIN_X_GAP, leading / 2) : Math.max(MIN_X_GAP, span * 0.75)
    let segment: RawFragment[] = []
    const flush = (): void => {
      if (segment.length > 0) lines.push(toLine(segment))
      segment = []
    }
    for (let i = 0; i < frags.length; i++) {
      if (i > 0) {
        const prev = frags[i - 1]
        const gap = frags[i].x - (prev.x + prev.width)
        intraRowGaps.push(gap)
        if (gap >= threshold) flush()
      }
      segment.push(frags[i])
    }
    flush()
  }

  lines.sort((a, b) => a.y - b.y || a.minX - b.minX)

  // A page whose every intra-row gap is tighter than its own leading reads
  // as aligned columns (e.g. a grid of short labels): emit column-major so
  // reading order follows each column top-to-bottom before moving right.
  if (multiRow && intraRowGaps.length > 0 && Math.max(...intraRowGaps) < leading) {
    const bucket = (line: RawLine): number => Math.round(line.minX / leading)
    lines.sort(
      (a, b) => bucket(a) - bucket(b) || a.y - b.y || a.minX - b.minX,
    )
  }

  return lines
}

/** Line width in page units. */
export function lineWidth(line: RawLine): number {
  return line.maxX - line.minX
}
