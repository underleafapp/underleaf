import { toSvg as drawesomeToSvg, nextId as drawesomeNextId } from "drawesome"
import type { Board, Stroke } from "drawesome"

// The fixed board drawings are made on. Strokes are stored in board units, so
// the board is a rendering constant rather than per-block data — a stored
// board could diverge from the actual stroke coordinates.
export const DRAWING_BOARD: Board = { w: 800, h: 600 }

export class DrawingRenderError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "DrawingRenderError"
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

// Defensive sanitization for strokes that may have survived an older draft or
// a corrupted payload: toSvg only needs id/pen/color/size/opacity/points, so
// drop anything that doesn't carry the minimal shape instead of failing the
// whole compile.
function isUsableStroke(value: unknown): value is Stroke {
  if (typeof value !== "object" || value === null) return false
  const s = value as Record<string, unknown>
  if (typeof s.id !== "number" || typeof s.pen !== "string" || typeof s.color !== "string") return false
  if (!isFiniteNumber(s.size) || !isFiniteNumber(s.opacity)) return false
  if (!Array.isArray(s.points) || s.points.length === 0) return false
  for (const pt of s.points) {
    if (!Array.isArray(pt) || pt.length < 2 || !isFiniteNumber(pt[0]) || !isFiniteNumber(pt[1])) return false
    if (pt.length > 2 && !isFiniteNumber(pt[2])) return false
  }
  return true
}

/**
 * Points a drawing is drawn with at most. A drawing is 800 × 600 board units, so this is far more than the eye can
 * tell apart; one with millions (48 MB in one test) took 36 s to open and kept the PDF from printing. Past it, each
 * stroke keeps an even share of its points (its ends always), as `underleaf check` warns.
 */
export const MAX_DRAWING_POINTS = 100_000

function thinned(strokes: Stroke[]): Stroke[] {
  const total = strokes.reduce((sum, stroke) => sum + stroke.points.length, 0)
  if (total <= MAX_DRAWING_POINTS) return strokes
  const share = MAX_DRAWING_POINTS / total
  return strokes.map((stroke) => {
    const keep = Math.max(2, Math.floor(stroke.points.length * share))
    if (stroke.points.length <= keep) return stroke
    const step = (stroke.points.length - 1) / (keep - 1)
    return { ...stroke, points: Array.from({ length: keep }, (_, index) => stroke.points[Math.round(index * step)]!) }
  })
}

export function sanitizeStrokes(strokes: unknown): Stroke[] {
  if (!Array.isArray(strokes)) return []
  return thinned(strokes.filter(isUsableStroke))
}

// drawesome assigns stroke ids from a module-level counter that resets to 0 on
// every page load, while stored strokes keep the ids they were saved with.
// Keep a module-level floor for ids that have already been reserved. Drawing
// components call this after every edit, so replaying the full stored maximum
// would make id allocation grow quadratically as a drawing grows.
let reservedStrokeIdHighWatermark = 0
const MAX_STROKE_ID_ADVANCE = 1_000_000

// Returns the greatest positive integer id that Drawesome's sequential
// counter must be advanced past. Fractional stroke ids cannot collide with
// Drawesome ids and are intentionally ignored.
export function strokeIdAdvanceCount(strokes: unknown): number {
  if (!Array.isArray(strokes)) return 0
  let maxId = 0
  for (const s of strokes) {
    const id = typeof s === "object" && s !== null ? (s as { id?: unknown }).id : undefined
    if (typeof id === "number" && Number.isSafeInteger(id) && id > maxId) maxId = id
  }
  return maxId
}

export function advanceStrokeIdCounter(strokes: unknown): void {
  const highestStoredId = strokeIdAdvanceCount(strokes)
  if (highestStoredId <= reservedStrokeIdHighWatermark || highestStoredId > MAX_STROKE_ID_ADVANCE) return

  // Drawesome exposes only nextId, so reserve exactly the missing range. The
  // returned value can jump ahead when the drawing surface has allocated IDs
  // between effects, so use it as the next loop boundary rather than a
  // separately incremented counter.
  while (reservedStrokeIdHighWatermark < highestStoredId) {
    const allocatedId = drawesomeNextId()
    if (!Number.isSafeInteger(allocatedId) || allocatedId <= reservedStrokeIdHighWatermark) return
    reservedStrokeIdHighWatermark = allocatedId
  }
}

// Eraser passes are rendered as SVG <mask>s (and multiply-blend layers for
// some pens), which non-browser SVG renderers do not fully support — such
// drawings are rasterized to PNG instead. Detected here so both compile and
// export share one definition.
export function hasEraseStrokes(strokes: unknown): boolean {
  if (!Array.isArray(strokes)) return false
  return strokes.some((s) => typeof s === "object" && s !== null && (s as { erase?: unknown }).erase === true)
}

export interface DrawingRenderResult {
  svg: string
  viewBox: { width: number; height: number }
}

// The background is always null: the drawing paints nothing itself, so the
// document page shows through in the PDF and Word keeps its white page.
/**
 * The pen's default ink. It stands for "the page's ink": on a dark page it is
 * drawn in the theme's ink, so a drawing made on white stays readable.
 */
export const DEFAULT_DRAWING_INK = "#111111"

export interface DrawingRenderOptions {
  /** The page's ink color; strokes in the default ink are drawn in it. */
  ink?: string
}

export function renderDrawingSvg(strokes: unknown, board: Board = DRAWING_BOARD, options: DrawingRenderOptions = {}): DrawingRenderResult {
  if (!isFiniteNumber(board.w) || !isFiniteNumber(board.h) || board.w <= 0 || board.h <= 0) {
    throw new DrawingRenderError("Drawing board dimensions are invalid")
  }
  try {
    const ink = options.ink && /^#[0-9a-f]{3,8}$/i.test(options.ink) ? options.ink : undefined
    const clean = sanitizeStrokes(strokes).map((stroke) => ink && stroke.color.toLowerCase() === DEFAULT_DRAWING_INK ? { ...stroke, color: ink } : stroke)
    const svg = drawesomeToSvg(clean, board.w, board.h, null)
    if (!svg || !svg.trim()) {
      throw new DrawingRenderError("Drawing serializer returned no SVG output")
    }
    return { svg, viewBox: { width: board.w, height: board.h } }
  } catch (err) {
    if (err instanceof DrawingRenderError) throw err
    const message = err instanceof Error ? err.message : String(err)
    throw new DrawingRenderError(message)
  }
}
