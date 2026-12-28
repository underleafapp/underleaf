import type { DrawingShape } from "./drawing-shapes"

type Pair = [number, number]
type Point = Extract<DrawingShape, { kind: "line" }>["from"]
type Box = [number, number, number, number]
type Width = (text: string, size: number) => number
type Resolved<T> = T extends unknown ? { [K in keyof T]: K extends "from" | "to" | "at" | "center" ? Pair : T[K] } : never
export type ResolvedShape = Resolved<DrawingShape>

function bounds(shape: ResolvedShape, width: Width): Box {
  switch (shape.kind) {
    case "rect": {
      const [x, y] = shape.at
      return [x, y, x + shape.size[0], y + shape.size[1]]
    }
    case "ellipse": {
      const [x, y] = shape.center
      const [rx, ry] = typeof shape.radius === "number" ? [shape.radius, shape.radius] : shape.radius
      return [x - rx, y - ry, x + rx, y + ry]
    }
    case "text": {
      const rows = shape.text.split("\n")
      const size = shape.size ?? 3
      const w = Math.max(...rows.map(row => width(row, size)))
      const x = shape.at[0] - (shape.align === "center" ? w / 2 : shape.align === "right" ? w : 0)
      return [x, shape.at[1], x + w, shape.at[1] + (rows.length - 1) * size * 1.6 + size]
    }
    default: {
      const points = "points" in shape ? shape.points : [shape.from, shape.to]
      const xs = points.map(p => p[0]), ys = points.map(p => p[1])
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    }
  }
}

function resolve(point: Point, boxes: Map<string, Box>): Pair | undefined {
  if (Array.isArray(point)) return point
  const [id, anchor, dx, dy] = typeof point === "string"
    ? [point.split(".", 1)[0]!, point.includes(".") ? point.slice(point.indexOf(".") + 1) : "", 0, 0] as const
    : [point.ref, point.anchor ?? "", point.dx ?? 0, point.dy ?? 0] as const
  const box = boxes.get(id.trim())
  if (!box) return
  const [left, top, right, bottom] = box
  const x = (left + right) / 2, y = (top + bottom) / 2
  switch (anchor.trim().toLowerCase()) {
    case "": case "c": case "center": return [x + dx, y + dy]
    case "top": case "n": return [x + dx, top + dy]
    case "bottom": case "s": return [x + dx, bottom + dy]
    case "left": case "w": return [left + dx, y + dy]
    case "right": case "e": return [right + dx, y + dy]
    case "top-left": case "topleft": case "nw": return [left + dx, top + dy]
    case "top-right": case "topright": case "ne": return [right + dx, top + dy]
    case "bottom-left": case "bottomleft": case "sw": return [left + dx, bottom + dy]
    case "bottom-right": case "bottomright": case "se": return [right + dx, bottom + dy]
  }
}

function place(shape: DrawingShape, boxes: Map<string, Box>): ResolvedShape | undefined {
  if ("from" in shape) {
    const from = resolve(shape.from, boxes), to = resolve(shape.to, boxes)
    if (from && to) return { ...shape, from, to }
  } else if ("at" in shape) {
    const at = resolve(shape.at, boxes)
    if (at) return { ...shape, at }
  } else if ("center" in shape) {
    const center = resolve(shape.center, boxes)
    if (center) return { ...shape, center }
  } else return shape
}

/** Match the Rust compiler: forward references are fine; cycles and missing anchors stay undrawn. */
export function resolveDrawingShapes(shapes: readonly DrawingShape[], width: Width) {
  const boxes = new Map<string, Box>()
  const result: (ResolvedShape | undefined)[] = []
  let previousSize: number
  do {
    previousSize = boxes.size
    shapes.forEach((shape, index) => {
      if (result[index]) return
      const placed = place(shape, boxes)
      result[index] = placed
      if (placed?.id && !boxes.has(placed.id.trim())) boxes.set(placed.id.trim(), bounds(placed, width))
    })
  } while (boxes.size > previousSize && result.includes(undefined))
  return result
}
