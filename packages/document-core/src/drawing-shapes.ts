import { z } from "zod"

/**
 * Agent-native drawing. Agents describe a drawing as shapes on a 100 × 75
 * grid (origin top-left, y grows downward) and this module compiles them into
 * the freehand strokes the editor and every exporter already understand. The
 * shapes stay on the node as the source of truth: recompiling replaces only
 * the strokes they produced, so ink a person adds by hand is kept.
 */

export const DRAWING_GRID = { width: 100, height: 75 } as const
/** Board units per grid unit; the drawing board is 800 × 600. */
const SCALE = 8

const COORD = z.number().finite().min(-50).max(200)
const POINT = z.tuple([COORD, COORD])
const POINTS = z.array(POINT).max(500)
const COLOR = z.string().trim().min(1).max(64)

const COMMON = {
  id: z.string().trim().min(1).max(128).optional(),
  color: COLOR.optional(),
  /** Line weight in grid units × 10, 1 (hairline) to 20; default 3. */
  weight: z.number().finite().min(0.5).max(20).optional(),
  dashed: z.boolean().optional(),
  /** Closed shapes only: a flat fill color (pick a light one; the outline is drawn over it). */
  fill: COLOR.optional(),
  /** Text centered in the shape (or beside a line's midpoint). */
  label: z.string().max(200).optional(),
  labelSize: z.number().finite().min(1).max(20).optional(),
}

export const DRAWING_SHAPE_SCHEMA = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("line"), from: POINT, to: POINT, ...COMMON }).strict(),
  z.object({ kind: z.literal("arrow"), from: POINT, to: POINT, head: z.enum(["end", "start", "both"]).optional(), ...COMMON }).strict(),
  z.object({ kind: z.literal("rect"), at: POINT, size: z.tuple([z.number().finite().positive().max(200), z.number().finite().positive().max(200)]), radius: z.number().finite().min(0).max(50).optional(), ...COMMON }).strict(),
  z.object({ kind: z.literal("ellipse"), center: POINT, radius: z.union([z.number().finite().positive().max(200), z.tuple([z.number().finite().positive().max(200), z.number().finite().positive().max(200)])]), ...COMMON }).strict(),
  z.object({ kind: z.literal("polygon"), points: POINTS.min(3), ...COMMON }).strict(),
  z.object({ kind: z.literal("polyline"), points: POINTS.min(2), ...COMMON }).strict(),
  z.object({ kind: z.literal("curve"), points: POINTS.min(2), closed: z.boolean().optional(), ...COMMON }).strict(),
  z.object({ kind: z.literal("text"), at: POINT, text: z.string().min(1).max(500), size: z.number().finite().min(1).max(20).optional(), align: z.enum(["left", "center", "right"]).optional(), ...COMMON }).strict(),
])
export type DrawingShape = z.infer<typeof DRAWING_SHAPE_SCHEMA>

export const DRAWING_SHAPES_SCHEMA = z.array(DRAWING_SHAPE_SCHEMA).max(500)

export const DRAWING_SHAPE_EXAMPLE: readonly DrawingShape[] = Object.freeze([
  { kind: "rect", id: "client", at: [8, 25], size: [24, 14], radius: 2, label: "Client" },
  { kind: "rect", id: "server", at: [68, 25], size: [24, 14], radius: 2, label: "Server", fill: "#bfdbfe" },
  { kind: "arrow", from: [32, 32], to: [68, 32], label: "HTTPS" },
  { kind: "ellipse", center: [80, 60], radius: [10, 6], label: "DB", color: "#16a34a" },
  { kind: "arrow", from: [80, 39], to: [80, 54], dashed: true },
])

type BoardPoint = [number, number]

export interface CompiledStroke {
  id: number
  pen: string
  color: string
  size: number
  opacity: number
  points: BoardPoint[]
  shape: { simulatePressure: false; taper: 0 }
  /** The shape that produced this stroke; strokes without it are hand-drawn. */
  shapeId: string
}

const DEFAULT_COLOR = "#1f2937"
const DEFAULT_WEIGHT = 3
/** Board units between samples; dense samples keep the pen's smoothing off corners. */
const STEP = 4

type Vec = [number, number]

function sampleSegment(a: Vec, b: Vec, out: Vec[], includeStart: boolean): void {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  const count = Math.max(1, Math.ceil(length / STEP))
  for (let index = includeStart ? 0 : 1; index <= count; index += 1) {
    const t = index / count
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }
}

function samplePath(points: readonly Vec[], closed: boolean): Vec[] {
  const out: Vec[] = []
  const all = closed && points.length > 2 ? [...points, points[0]!] : points
  for (let index = 1; index < all.length; index += 1) sampleSegment(all[index - 1]!, all[index]!, out, index === 1)
  if (all.length === 1) out.push(all[0]!)
  return out
}

/** Split a sampled path into dash strokes. */
function dashes(path: readonly Vec[], weight: number): Vec[][] {
  const on = Math.max(10, weight * 4)
  const off = Math.max(7, weight * 3)
  const result: Vec[][] = []
  let current: Vec[] = []
  let travelled = 0
  let drawing = true
  for (let index = 0; index < path.length; index += 1) {
    const point = path[index]!
    if (index > 0) travelled += Math.hypot(point[0] - path[index - 1]![0], point[1] - path[index - 1]![1])
    if (drawing) current.push(point)
    if (drawing && travelled >= on) { result.push(current); current = []; drawing = false; travelled = 0 }
    else if (!drawing && travelled >= off) { drawing = true; travelled = 0; current = [point] }
  }
  if (current.length > 1) result.push(current)
  return result
}

function catmullRom(points: readonly Vec[], closed: boolean): Vec[] {
  if (points.length < 3) return [...points]
  const result: Vec[] = []
  const count = points.length
  const at = (index: number) => closed ? points[(index + count) % count]! : points[Math.max(0, Math.min(count - 1, index))]!
  const segments = closed ? count : count - 1
  for (let index = 0; index < segments; index += 1) {
    const [p0, p1, p2, p3] = [at(index - 1), at(index), at(index + 1), at(index + 2)]
    const steps = Math.max(4, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / STEP))
    for (let step = index === 0 ? 0 : 1; step <= steps; step += 1) {
      const t = step / steps
      const t2 = t * t
      const t3 = t2 * t
      result.push([0, 1].map((axis) => 0.5 * (2 * p1[axis]! + (-p0[axis]! + p2[axis]!) * t + (2 * p0[axis]! - 5 * p1[axis]! + 4 * p2[axis]! - p3[axis]!) * t2 + (-p0[axis]! + 3 * p1[axis]! - 3 * p2[axis]! + p3[axis]!) * t3)) as Vec)
    }
  }
  return result
}

function ellipsePoints(center: Vec, rx: number, ry: number): Vec[] {
  const circumference = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)))
  const count = Math.max(24, Math.min(360, Math.ceil(circumference / STEP)))
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2
    return [center[0] + rx * Math.cos(angle), center[1] + ry * Math.sin(angle)] as Vec
  })
}

function roundedRectPoints(x: number, y: number, w: number, h: number, radius: number): Vec[] {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2))
  if (r === 0) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
  const corner = (cx: number, cy: number, start: number): Vec[] => Array.from({ length: 7 }, (_, index) => {
    const angle = start + (index / 6) * (Math.PI / 2)
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)] as Vec
  })
  return [
    ...corner(x + w - r, y + r, -Math.PI / 2),
    ...corner(x + w - r, y + h - r, 0),
    ...corner(x + r, y + h - r, Math.PI / 2),
    ...corner(x + r, y + r, Math.PI),
  ]
}

/** Horizontal scanlines clipped to a polygon, for highlighter fills. */
function scanlineFill(polygon: readonly Vec[], spacing: number): Vec[][] {
  const ys = polygon.map((point) => point[1])
  const top = Math.min(...ys)
  const bottom = Math.max(...ys)
  const lines: Vec[][] = []
  for (let y = top + spacing / 2; y < bottom; y += spacing) {
    const crossings: number[] = []
    for (let index = 0; index < polygon.length; index += 1) {
      const a = polygon[index]!
      const b = polygon[(index + 1) % polygon.length]!
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) crossings.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
    }
    crossings.sort((left, right) => left - right)
    for (let index = 0; index + 1 < crossings.length; index += 2) {
      // Round caps reach half the pen width past each end.
      const inset = spacing * 0.62
      const start = crossings[index]! + inset
      const end = crossings[index + 1]! - inset
      if (end > start) {
        const line: Vec[] = []
        sampleSegment([start, y], [end, y], line, true)
        lines.push(line)
      }
    }
  }
  return lines
}

// A single-stroke lettering face on a 6-unit cap height. Lowercase renders as
// small capitals, which stay legible at drawing sizes.
type Glyph = { w: number; p: Vec[][] }
const O: Vec[] = [[1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0]]
const P: Vec[] = [[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]]
const GLYPHS: Record<string, Glyph> = {
  A: { w: 4, p: [[[0, 6], [2, 0], [4, 6]], [[0.7, 4], [3.3, 4]]] },
  B: { w: 4, p: [[[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]], [[3, 3], [4, 4], [4, 5], [3, 6], [0, 6]]] },
  C: { w: 4, p: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5]]] },
  D: { w: 4, p: [[[0, 0], [0, 6], [2.5, 6], [4, 4.5], [4, 1.5], [2.5, 0], [0, 0]]] },
  E: { w: 4, p: [[[4, 0], [0, 0], [0, 6], [4, 6]], [[0, 3], [3, 3]]] },
  F: { w: 4, p: [[[4, 0], [0, 0], [0, 6]], [[0, 3], [3, 3]]] },
  G: { w: 4, p: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 3.5], [2.5, 3.5]]] },
  H: { w: 4, p: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]] },
  I: { w: 2, p: [[[0, 0], [2, 0]], [[1, 0], [1, 6]], [[0, 6], [2, 6]]] },
  J: { w: 4, p: [[[4, 0], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  K: { w: 4, p: [[[0, 0], [0, 6]], [[4, 0], [0, 3.5]], [[1.3, 2.7], [4, 6]]] },
  L: { w: 4, p: [[[0, 0], [0, 6], [4, 6]]] },
  M: { w: 5, p: [[[0, 6], [0, 0], [2.5, 3.5], [5, 0], [5, 6]]] },
  N: { w: 4, p: [[[0, 6], [0, 0], [4, 6], [4, 0]]] },
  O: { w: 4, p: [O] },
  P: { w: 4, p: [P] },
  Q: { w: 4, p: [O, [[2.5, 4.5], [4.2, 6.2]]] },
  R: { w: 4, p: [P, [[2, 3], [4, 6]]] },
  S: { w: 4, p: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 2], [1, 3], [3, 3], [4, 4], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  T: { w: 4, p: [[[0, 0], [4, 0]], [[2, 0], [2, 6]]] },
  U: { w: 4, p: [[[0, 0], [0, 5], [1, 6], [3, 6], [4, 5], [4, 0]]] },
  V: { w: 4, p: [[[0, 0], [2, 6], [4, 0]]] },
  W: { w: 5, p: [[[0, 0], [1.25, 6], [2.5, 2], [3.75, 6], [5, 0]]] },
  X: { w: 4, p: [[[0, 0], [4, 6]], [[4, 0], [0, 6]]] },
  Y: { w: 4, p: [[[0, 0], [2, 3], [4, 0]], [[2, 3], [2, 6]]] },
  Z: { w: 4, p: [[[0, 0], [4, 0], [0, 6], [4, 6]]] },
  "0": { w: 4, p: [O, [[3.5, 0.8], [0.5, 5.2]]] },
  "1": { w: 3, p: [[[0.5, 1], [1.5, 0], [1.5, 6]], [[0.5, 6], [2.5, 6]]] },
  "2": { w: 4, p: [[[0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [0, 6], [4, 6]]] },
  "3": { w: 4, p: [[[0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3], [1.5, 3]], [[3, 3], [4, 4], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  "4": { w: 4, p: [[[3, 6], [3, 0], [0, 4], [4, 4]]] },
  "5": { w: 4, p: [[[4, 0], [0, 0], [0, 3], [3, 3], [4, 4], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  "6": { w: 4, p: [[[3.5, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]]] },
  "7": { w: 4, p: [[[0, 0], [4, 0], [1.5, 6]]] },
  "8": { w: 4, p: [[[1, 3], [0, 2], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3], [1, 3], [0, 4], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3]]] },
  "9": { w: 4, p: [[[4, 3], [1, 3], [0, 2], [0, 1], [1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [0.5, 6]]] },
  ".": { w: 1, p: [[[0.5, 5.7], [0.5, 6]]] },
  ",": { w: 1, p: [[[0.7, 5.4], [0.2, 7]]] },
  ":": { w: 1, p: [[[0.5, 1.7], [0.5, 2]], [[0.5, 5.7], [0.5, 6]]] },
  ";": { w: 1, p: [[[0.5, 1.7], [0.5, 2]], [[0.7, 5.4], [0.2, 7]]] },
  "-": { w: 3, p: [[[0, 3], [3, 3]]] },
  "_": { w: 4, p: [[[0, 6.6], [4, 6.6]]] },
  "+": { w: 4, p: [[[0, 3], [4, 3]], [[2, 1], [2, 5]]] },
  "=": { w: 4, p: [[[0, 2], [4, 2]], [[0, 4], [4, 4]]] },
  "*": { w: 4, p: [[[2, 1], [2, 5]], [[0.3, 2], [3.7, 4]], [[3.7, 2], [0.3, 4]]] },
  "/": { w: 4, p: [[[0, 6], [4, 0]]] },
  "\\": { w: 4, p: [[[0, 0], [4, 6]]] },
  "|": { w: 1, p: [[[0.5, -0.5], [0.5, 6.5]]] },
  "(": { w: 2, p: [[[2, -0.5], [0.5, 1.5], [0.5, 4.5], [2, 6.5]]] },
  ")": { w: 2, p: [[[0, -0.5], [1.5, 1.5], [1.5, 4.5], [0, 6.5]]] },
  "[": { w: 2, p: [[[2, -0.5], [0, -0.5], [0, 6.5], [2, 6.5]]] },
  "]": { w: 2, p: [[[0, -0.5], [2, -0.5], [2, 6.5], [0, 6.5]]] },
  "<": { w: 4, p: [[[4, 1], [0, 3], [4, 5]]] },
  ">": { w: 4, p: [[[0, 1], [4, 3], [0, 5]]] },
  "!": { w: 1, p: [[[0.5, 0], [0.5, 4.2]], [[0.5, 5.7], [0.5, 6]]] },
  "?": { w: 4, p: [[[0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [2, 3.5], [2, 4.3]], [[2, 5.7], [2, 6]]] },
  "'": { w: 1, p: [[[0.5, 0], [0.5, 1.6]]] },
  "\"": { w: 2, p: [[[0, 0], [0, 1.6]], [[2, 0], [2, 1.6]]] },
  "%": { w: 4, p: [[[0, 6], [4, 0]], [[0.4, 0.4], [1.4, 0.4], [1.4, 1.4], [0.4, 1.4], [0.4, 0.4]], [[2.6, 4.6], [3.6, 4.6], [3.6, 5.6], [2.6, 5.6], [2.6, 4.6]]] },
  "#": { w: 4, p: [[[1.3, 0], [0.7, 6]], [[3.3, 0], [2.7, 6]], [[0, 2], [4, 2]], [[0, 4], [4, 4]]] },
  "&": { w: 4, p: [[[4, 6], [0.8, 2], [0.8, 0.8], [1.6, 0], [2.6, 0.8], [2.6, 1.6], [0, 4], [0, 5.2], [1, 6], [2.4, 6], [4, 3.8]]] },
  "@": { w: 5, p: [[[3.5, 4], [3.5, 2], [1.5, 2], [1.5, 4], [3.5, 4], [5, 4], [5, 1], [4, 0], [1, 0], [0, 1], [0, 5], [1, 6], [4, 6]]] },
  "$": { w: 4, p: [[[4, 1], [3, 0.4], [1, 0.4], [0, 1.2], [0, 2.2], [1, 3], [3, 3], [4, 3.8], [4, 4.8], [3, 5.6], [1, 5.6], [0, 5]], [[2, -0.5], [2, 6.5]]] },
  "^": { w: 4, p: [[[0, 2], [2, 0], [4, 2]]] },
  "~": { w: 4, p: [[[0, 3.4], [1, 2.6], [3, 3.4], [4, 2.6]]] },
  "°": { w: 2, p: [[[0.5, 0], [1.5, 0], [1.5, 1], [0.5, 1], [0.5, 0]]] },
  "→": { w: 5, p: [[[0, 3], [5, 3]], [[3.5, 1.5], [5, 3], [3.5, 4.5]]] },
  "←": { w: 5, p: [[[5, 3], [0, 3]], [[1.5, 1.5], [0, 3], [1.5, 4.5]]] },
}
const SPACE = 2.6
const GAP = 1.4

function glyphFor(char: string): { glyph: Glyph; small: boolean } | null {
  if (char === " ") return null
  const upper = char.toUpperCase()
  const glyph = GLYPHS[char] ?? GLYPHS[upper] ?? GLYPHS["?"]!
  return { glyph, small: char !== upper && /\p{Ll}/u.test(char) }
}

/** Width of a line of lettering, in grid units, for a given cap height. */
export function textWidth(text: string, size: number): number {
  const unit = size / 6
  let width = 0
  for (const char of text) {
    const entry = glyphFor(char)
    width += entry ? (entry.glyph.w * (entry.small ? 0.78 : 1) + GAP) * unit : SPACE * unit
  }
  return Math.max(0, width - GAP * unit)
}

/** Polylines (grid units) for a line of lettering whose baseline-left is (x, y + size). */
function textPolylines(text: string, x: number, y: number, size: number, align: "left" | "center" | "right"): Vec[][] {
  const unit = size / 6
  const total = textWidth(text, size)
  let cursor = align === "center" ? x - total / 2 : align === "right" ? x - total : x
  const lines: Vec[][] = []
  for (const char of text) {
    const entry = glyphFor(char)
    if (!entry) { cursor += SPACE * unit; continue }
    const scale = entry.small ? 0.78 : 1
    const top = y + (entry.small ? 6 * unit * (1 - scale) : 0)
    for (const path of entry.glyph.p) lines.push(path.map(([gx, gy]) => [cursor + gx * unit * scale, top + gy * unit * scale] as Vec))
    cursor += (entry.glyph.w * scale + GAP) * unit
  }
  return lines
}

function multilineText(text: string, cx: number, cy: number, size: number, align: "left" | "center" | "right", anchorTop = false): Vec[][] {
  const rows = text.split("\n")
  const leading = size * 1.6
  const top = anchorTop ? cy : cy - ((rows.length - 1) * leading + size) / 2
  return rows.flatMap((row, index) => textPolylines(row, cx, top + index * leading, size, align))
}

function shapeOutline(shape: DrawingShape): { paths: Vec[][]; closed: boolean; area: Vec[] | null; center: Vec } {
  switch (shape.kind) {
    case "line":
    case "arrow": {
      const paths: Vec[][] = [[shape.from, shape.to]]
      if (shape.kind === "arrow") {
        const head = shape.head ?? "end"
        const length = Math.hypot(shape.to[0] - shape.from[0], shape.to[1] - shape.from[1])
        const size = Math.max(1.6, Math.min(4, length * 0.25))
        const wing = (tip: Vec, tail: Vec): Vec[] => {
          const angle = Math.atan2(tip[1] - tail[1], tip[0] - tail[0])
          return [
            [tip[0] - size * Math.cos(angle - 0.45), tip[1] - size * Math.sin(angle - 0.45)],
            tip,
            [tip[0] - size * Math.cos(angle + 0.45), tip[1] - size * Math.sin(angle + 0.45)],
          ]
        }
        if (head === "end" || head === "both") paths.push(wing(shape.to, shape.from))
        if (head === "start" || head === "both") paths.push(wing(shape.from, shape.to))
      }
      return { paths, closed: false, area: null, center: [(shape.from[0] + shape.to[0]) / 2, (shape.from[1] + shape.to[1]) / 2] }
    }
    case "rect": {
      const [x, y] = shape.at
      const [w, h] = shape.size
      const outline = roundedRectPoints(x, y, w, h, shape.radius ?? 0)
      return { paths: [outline], closed: true, area: outline, center: [x + w / 2, y + h / 2] }
    }
    case "ellipse": {
      const [rx, ry] = typeof shape.radius === "number" ? [shape.radius, shape.radius] : shape.radius
      const outline = ellipsePoints(shape.center, rx, ry)
      return { paths: [outline], closed: true, area: outline, center: shape.center }
    }
    case "polygon": {
      const xs = shape.points.map((point) => point[0])
      const ys = shape.points.map((point) => point[1])
      return { paths: [shape.points], closed: true, area: shape.points, center: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2] }
    }
    case "polyline": {
      const middle = shape.points[Math.floor(shape.points.length / 2)]!
      return { paths: [shape.points], closed: false, area: null, center: middle }
    }
    case "curve": {
      const closed = shape.closed === true
      const smooth = catmullRom(shape.points, closed)
      const xs = shape.points.map((point) => point[0])
      const ys = shape.points.map((point) => point[1])
      return { paths: [smooth], closed, area: closed ? smooth : null, center: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2] }
    }
    case "text":
      return { paths: [], closed: false, area: null, center: shape.at }
  }
}

function toBoard(path: readonly Vec[]): BoardPoint[] {
  return path.map(([x, y]) => [Math.round(x * SCALE * 10) / 10, Math.round(y * SCALE * 10) / 10])
}

/** Stable id for each shape: its own id, or its position in the list. */
export function shapeKey(shape: DrawingShape, index: number): string {
  return shape.id ?? `shape-${index + 1}`
}

/** Compile shapes into strokes. Ids are half-integers so they never collide with the editor's integer ids. */
export function compileDrawingShapes(shapes: readonly DrawingShape[]): CompiledStroke[] {
  const strokes: CompiledStroke[] = []
  const push = (shapeId: string, pen: string, color: string, size: number, opacity: number, path: Vec[]) => {
    if (path.length === 0) return
    strokes.push({ id: strokes.length + 0.5, pen, color, size, opacity, points: toBoard(path), shape: { simulatePressure: false, taper: 0 }, shapeId })
  }
  shapes.forEach((shape, index) => {
    const key = shapeKey(shape, index)
    const color = shape.color ?? DEFAULT_COLOR
    const weight = shape.weight ?? DEFAULT_WEIGHT
    const size = weight * 0.8
    const outline = shapeOutline(shape)
    if (shape.fill && outline.area) {
      // Opaque bands of a plain technical pen: overlap is invisible, and no multiply blend darkens it into stripes.
      const spacing = 1.5
      for (const line of scanlineFill(outline.area.map(([x, y]) => [x * SCALE, y * SCALE] as Vec), spacing * SCALE)) {
        push(key, "fineliner", shape.fill, spacing * SCALE * 1.25, 1, line.map(([x, y]) => [x / SCALE, y / SCALE] as Vec))
      }
    }
    outline.paths.forEach((path, pathIndex) => {
      const sampled = samplePath(path.map(([x, y]) => [x * SCALE, y * SCALE] as Vec), outline.closed && pathIndex === 0)
      // Only the body is dashed; arrowheads stay solid.
      const pieces = shape.dashed && pathIndex === 0 ? dashes(sampled, size) : [sampled]
      for (const piece of pieces) push(key, "fineliner", color, size, 1, piece.map(([x, y]) => [x / SCALE, y / SCALE] as Vec))
    })
    const textSize = shape.kind === "text" ? shape.size ?? 3 : shape.labelSize ?? 2.6
    const textWeight = Math.max(0.9, Math.min(size, textSize * 0.55))
    const lettering = shape.kind === "text"
      ? multilineText(shape.text, shape.at[0], shape.at[1], textSize, shape.align ?? "left", true)
      : shape.label
        ? labelLettering(shape, outline.center, textSize)
        : []
    for (const path of lettering) {
      const sampled = samplePath(path.map(([x, y]) => [x * SCALE, y * SCALE] as Vec), false)
      push(key, "fineliner", shape.kind === "text" ? color : shape.color ?? DEFAULT_COLOR, textWeight, 1, sampled.map(([x, y]) => [x / SCALE, y / SCALE] as Vec))
    }
  })
  return strokes
}

function labelLettering(shape: DrawingShape, center: Vec, size: number): Vec[][] {
  const label = shape.label ?? ""
  if (shape.kind === "line" || shape.kind === "arrow") {
    // Sit the label just above the line's midpoint.
    return multilineText(label, center[0], center[1] - size * 1.3, size, "center")
  }
  const fitted = fitLabel(label, size, labelRoom(shape))
  return multilineText(fitted.text, center[0], center[1], fitted.size, "center")
}

/** Inner width a closed shape offers its label, or undefined when it has no simple box. */
function labelRoom(shape: DrawingShape): number | undefined {
  if (shape.kind === "rect") return shape.size[0] - 2
  if (shape.kind === "ellipse") return (Array.isArray(shape.radius) ? shape.radius[0] : shape.radius) * 2 * 0.8 - 1
  return undefined
}

/**
 * Agents size boxes by eye, so a label that would spill out of its box is wrapped at the
 * space nearest its middle and, if still too wide, set smaller (never below 1.6).
 */
export function fitLabel(label: string, size: number, room: number | undefined): { text: string; size: number } {
  if (room === undefined || room <= 0 || label.includes("\n")) return { text: label, size }
  const widest = (text: string, at: number) => Math.max(...text.split("\n").map((row) => textWidth(row, at)))
  if (textWidth(label, size) <= room) return { text: label, size }
  let text = label
  const spaces = [...label.matchAll(/ /g)].map((match) => match.index!)
  if (spaces.length) {
    const middle = label.length / 2
    const cut = spaces.reduce((best, index) => (Math.abs(index - middle) < Math.abs(best - middle) ? index : best))
    text = `${label.slice(0, cut)}\n${label.slice(cut + 1)}`
  }
  const width = widest(text, size)
  return { text, size: width <= room ? size : Math.max(1.6, size * room / width) }
}

/** True for strokes that a shape produced (and a recompile may replace). */
export function isShapeStroke(stroke: unknown): boolean {
  return typeof stroke === "object" && stroke !== null && typeof (stroke as { shapeId?: unknown }).shapeId === "string"
}

/**
 * Return the drawing node with its shape strokes rebuilt from `shapes`. Hand
 * drawn strokes keep their order after the shapes, so they stay on top.
 */
export function withCompiledShapes<T extends Record<string, unknown>>(node: T): T {
  if (node.type !== "drawing" || !Array.isArray(node.shapes)) return node
  const parsed = DRAWING_SHAPES_SCHEMA.safeParse(node.shapes)
  if (!parsed.success) return node
  const handDrawn = Array.isArray(node.strokes) ? node.strokes.filter((stroke) => !isShapeStroke(stroke)) : []
  const compiled = compileDrawingShapes(parsed.data)
  // Hand-drawn ids must stay unique next to the compiled half-integer ids.
  return { ...node, strokes: [...compiled, ...handDrawn] }
}

/** Every distinct problem in a shapes array, with the shape index. */
export function drawingShapeIssues(value: unknown): string[] {
  const parsed = DRAWING_SHAPES_SCHEMA.safeParse(value)
  if (parsed.success) {
    const ids = parsed.data.map(shapeKey)
    const duplicate = ids.find((id, index) => ids.indexOf(id) !== index)
    return duplicate ? [`Duplicate shape id "${duplicate}"`] : []
  }
  return parsed.error.issues.slice(0, 5).map((issue) => `shapes.${issue.path.join(".")}: ${issue.message}`)
}
