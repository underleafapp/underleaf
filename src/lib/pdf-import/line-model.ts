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
}

export interface RawLine {
  fragments: RawFragment[]
  /** Leftmost fragment edge. */
  minX: number
  /** Rightmost fragment edge. */
  maxX: number
  /** Baseline of the line (first fragment's y). */
  y: number
  /** Fragments joined in reading order. */
  text: string
  /** Maximum fragment size on the line. */
  size: number
  /** True when any fragment is bold. */
  bold: boolean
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
const DEFAULT_X_GAP_FACTOR = 1.5

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function joinFragmentText(line: RawLine): string {
  let out = ""
  let prevRight = -Infinity
  for (const frag of line.fragments) {
    const gap = frag.x - prevRight
    out += (gap > 2 && out !== "") ? ` ${frag.text}` : frag.text
    prevRight = frag.x + frag.width
  }
  return out
}

export function buildLines(fragments: RawFragment[], options?: BuildLinesOptions): RawLine[] {
  const yToleranceFactor = options?.yToleranceFactor ?? DEFAULT_Y_TOLERANCE_FACTOR

  const sorted = [...fragments].sort((a, b) => a.y - b.y || a.x - b.x)

  // A fragment joins an existing line when its baseline is within ~one line
  // height of the line's baseline AND it overlaps the line's x-range (or
  // sits within a word-gap of it). The generous y rule lets super/subscripts
  // (raised/lowered baselines) join their parent line; the x rule keeps
  // side-by-side columns apart.
  const lines: RawLine[] = []
  for (const frag of sorted) {
    const gap = Math.max(8, frag.height * DEFAULT_X_GAP_FACTOR)
    let target: RawLine | null = null
    for (const line of lines) {
      const yOk = Math.abs(frag.y - line.y) <= Math.max(line.size, frag.height) * yToleranceFactor
      const xOk = frag.x <= line.maxX + gap && frag.x + frag.width >= line.minX - gap
      if (yOk && xOk) {
        target = line
        break
      }
    }

    if (target) {
      target.fragments.push(frag)
      target.minX = Math.min(target.minX, frag.x)
      target.maxX = Math.max(target.maxX, frag.x + frag.width)
      target.size = Math.max(target.size, frag.size)
      // The deepest baseline wins — a superscript must not drag the line's
      // baseline up (that would skew edge-band and heading detection).
      target.y = Math.max(target.y, frag.y)
      if (frag.bold) target.bold = true
    } else {
      lines.push({
        fragments: [frag],
        minX: frag.x,
        maxX: frag.x + frag.width,
        y: frag.y,
        text: frag.text,
        size: frag.size,
        bold: frag.bold,
      })
    }
  }

  for (const line of lines) {
    line.fragments.sort((a, b) => a.x - b.x)
    line.text = joinFragmentText(line)
  }

  lines.sort((a, b) => a.y - b.y || a.minX - b.minX)
  return lines
}

/** Line width in page units. */
export function lineWidth(line: RawLine): number {
  return line.maxX - line.minX
}
