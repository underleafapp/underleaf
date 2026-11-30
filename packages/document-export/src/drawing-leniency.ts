import { DRAWING_GRID } from "@underleaf/document-core/drawing-shapes"
import { isRecord, type Json } from "./underleaf-md-shared"

/**
 * Drawings as agents actually write them. Two habits used to cost a second write, or worse,
 * printed wrong without a word:
 * - a graph (`{"nodes": [...], "edges": [...]}`) instead of shapes: that is a flowchart, so it
 *   becomes a Mermaid diagram, laid out automatically;
 * - shapes placed past the 100 × 75 grid (x up to 204): they fell off the canvas. The whole
 *   drawing is scaled and moved back onto the grid, keeping its proportions.
 */

const MARGIN = 2

type Point = [number, number]
const isPoint = (value: unknown): value is Point => Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === "number" && Number.isFinite(item))

/** The extreme points a shape covers, for its bounding box. */
function extent(shape: Json): Point[] {
  const points: Point[] = []
  for (const key of ["from", "to"]) if (isPoint(shape[key])) points.push(shape[key])
  if (isPoint(shape.at)) {
    points.push(shape.at)
    if (isPoint(shape.size)) points.push([shape.at[0] + shape.size[0], shape.at[1] + shape.size[1]])
  }
  if (isPoint(shape.center)) {
    const [rx, ry] = typeof shape.radius === "number" ? [shape.radius, shape.radius] : isPoint(shape.radius) ? shape.radius : [0, 0]
    points.push([shape.center[0] - rx, shape.center[1] - ry], [shape.center[0] + rx, shape.center[1] + ry])
  }
  if (Array.isArray(shape.points)) for (const point of shape.points) if (isPoint(point)) points.push(point)
  return points
}

/** Shapes moved and scaled to fit the grid, or undefined when they already fit. */
export function fitShapesToGrid(shapes: unknown[]): { shapes: unknown[]; scale: number } | undefined {
  const all = shapes.filter(isRecord).flatMap(extent)
  if (!all.length) return undefined
  const minX = Math.min(...all.map((point) => point[0])), maxX = Math.max(...all.map((point) => point[0]))
  const minY = Math.min(...all.map((point) => point[1])), maxY = Math.max(...all.map((point) => point[1]))
  if (minX >= 0 && minY >= 0 && maxX <= DRAWING_GRID.width && maxY <= DRAWING_GRID.height) return undefined
  const scale = Math.min(1, (DRAWING_GRID.width - 2 * MARGIN) / Math.max(maxX - minX, 1), (DRAWING_GRID.height - 2 * MARGIN) / Math.max(maxY - minY, 1))
  const round = (value: number) => Math.round(value * 100) / 100
  const move = (point: Point): Point => [round(MARGIN + (point[0] - minX) * scale), round(MARGIN + (point[1] - minY) * scale)]
  const size = (value: unknown) => (typeof value === "number" ? round(value * scale) : isPoint(value) ? [round(value[0] * scale), round(value[1] * scale)] : value)
  const fitted = shapes.map((shape) => {
    if (!isRecord(shape)) return shape
    const next: Json = { ...shape }
    for (const key of ["from", "to", "at", "center"]) if (isPoint(next[key])) next[key] = move(next[key] as Point)
    if (Array.isArray(next.points)) next.points = next.points.map((point) => (isPoint(point) ? move(point) : point))
    if (next.size !== undefined && next.kind !== "text") next.size = size(next.size)
    if (next.radius !== undefined && next.kind !== "rect") next.radius = size(next.radius)
    return next
  })
  return { shapes: fitted, scale }
}

const MERMAID_ID = /[^A-Za-z0-9_]/g

/** A `{nodes, edges}` graph as Mermaid flowchart source, or undefined when it is not one. */
export function graphAsFlowchart(body: Json): string | undefined {
  if (!Array.isArray(body.nodes) || !Array.isArray(body.edges) || body.shapes !== undefined) return undefined
  const ids = new Map<string, string>()
  const idFor = (raw: unknown) => {
    const key = String(raw)
    if (!ids.has(key)) ids.set(key, `n${ids.size}_${key.replace(MERMAID_ID, "")}`.slice(0, 40))
    return ids.get(key)!
  }
  const text = (value: unknown) => String(value).replace(/"/g, "'")
  const lines = [`flowchart ${body.direction === "TB" || body.direction === "TD" || body.direction === "vertical" ? "TD" : "LR"}`]
  for (const node of body.nodes) {
    if (!isRecord(node) || (node.id === undefined && node.label === undefined)) return undefined
    lines.push(`  ${idFor(node.id ?? node.label)}["${text(node.label ?? node.text ?? node.id)}"]`)
  }
  for (const edge of body.edges) {
    if (!isRecord(edge)) return undefined
    const from = edge.from ?? edge.source, to = edge.to ?? edge.target
    if (from === undefined || to === undefined) return undefined
    const label = typeof edge.label === "string" && edge.label ? `|${text(edge.label)}|` : ""
    lines.push(`  ${idFor(from)} -->${label} ${idFor(to)}`)
  }
  return lines.join("\n")
}
