import type { FoldEdge, FoldPlan } from "./mermaid-fold-plan"

/** Puts rows that Pele drew under each other and draws the arrows between them, and the boxes around them. */

const ROW_GAP = 28
const CORNER = 8
/** The margin Pele leaves around a drawing. */
const ROW_PADDING = 8
const BOX_PADDING = 10
/** Keeps a box's outline inside the drawing. */
const BOX_MARGIN = 2
/** Room left of the rows for a cycle's return arrow. */
const RETURN_MARGIN = 24

export interface Drawn {
  svg: string
  width: number
  height: number
}

/** What a fold needs of a diagram kind: its graph, and a way to draw part of it. */
export interface Foldable {
  vertices: string[]
  /** Vertices that stay together, such as a subgraph and its nodes. */
  together: [string, string][]
  edges: FoldEdge[]
  /** Draw only these vertices, with the edges between them, or only one edge. */
  draw(keep: ReadonlySet<string>, direction: "LR" | "TB", onlyEdge?: number): Drawn
  /** Boxes drawn around whole rows: the one a vertex is in, and how Pele draws it around one of its steps. */
  boxes?: { of: ReadonlyMap<string, string>; draw(id: string): Drawn }
}

export interface Row {
  /** The row's first and last piece. */
  first: number
  last: number
  drawn: Drawn
  /** The box the row is in. */
  box?: string
}

interface Point {
  x: number
  y: number
}

const escapeAttribute = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

function nodeCenters(svg: string): Map<string, Point> {
  const centers = new Map<string, Point>()
  for (const [, id, x, y] of svg.matchAll(/<g class="pele-node[^>]*? data-id="([^"]*)" transform="translate\(([-\d.]+),([-\d.]+)\)"/g)) {
    centers.set(id!, { x: Number(x), y: Number(y) })
  }
  return centers
}

function centerOf(centers: Map<string, Point>, id: string): Point {
  const center = centers.get(escapeAttribute(id))
  if (!center) throw new Error(`No node ${id} in the drawing`)
  return center
}

const round = (value: number) => Math.round(value * 100) / 100
const innerSvg = (svg: string) => svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>"))

const sameColumn = (a: Point, b: Point) => Math.abs(a.x - b.x) < 24

/** The rows under each other with their arrows, or the arrow that has a step in its way. */
export function stackRows(graph: Foldable, plan: FoldPlan, rows: Row[], back?: number): Drawn | number | undefined {
  const inset = graph.boxes ? BOX_MARGIN + BOX_PADDING : 0
  let boxes = ""
  let body = ""
  let arrows = ""
  let labels = ""
  let width = Math.max(...rows.map(({ drawn }) => drawn.width)) + 2 * inset
  /** Where each row starts. */
  const tops: number[] = []
  const boxParts = new Map([...new Set(rows.flatMap((row) => row.box ?? []))].map((id) => [id, partsOfBox(graph.boxes!.draw(id).svg)]))
  /** Room above a row for the title of the box it opens. */
  const header = (index: number) => {
    const id = rows[index]!.box
    return id === undefined || id === rows[index - 1]?.box ? 0 : boxParts.get(id)!.header
  }
  let boxTop = graph.boxes ? BOX_MARGIN : 0
  tops.push(boxTop + header(0))
  for (const [index, { last, drawn, box: id }] of rows.entries()) {
    const top = tops[index]!
    const next = rows[index + 1]
    // Unmoved, the first row keeps the drawing's own accessible title where screen readers look for it.
    body += inset === 0 && top === 0 ? innerSvg(drawn.svg) : `<g transform="translate(${inset},${round(top)})">${innerSvg(drawn.svg)}</g>`
    let bottom = top + drawn.height
    if (id !== undefined && next?.box !== id) {
      bottom += BOX_PADDING
      const parts = boxParts.get(id)!
      const inBox = rows.filter((row) => row.box === id)
      const boxWidth = Math.max(parts.width, ...inBox.map((row) => row.drawn.width + 2 * BOX_PADDING))
      width = Math.max(width, boxWidth + 2 * BOX_MARGIN)
      // An arrow from the row above comes down onto the first step; a title it would cross goes to the right.
      const link = plan.links[inBox[0]!.first - 1]
      const entry = link === undefined ? Infinity : inset + centerOf(nodeCenters(inBox[0]!.drawn.svg), graph.edges[link]!.to).x
      boxes += boxSvg(parts, { x: BOX_MARGIN, y: boxTop, width: boxWidth, height: bottom - boxTop }, entry < parts.width)
    }
    if (!next) {
      tops.push(bottom)
      break
    }
    const link = plan.links[last]
    const edge = link === undefined ? undefined : graph.edges[link]!
    const arrow = edge && arrowParts(graph.draw(new Set([edge.from, edge.to]), "TB", link).svg, edge)
    const gap = arrow?.label ? Math.max(ROW_GAP, arrow.label.height + 12) : ROW_GAP
    if (next?.box !== id) boxTop = bottom + gap
    tops.push(bottom + gap + header(index + 1))
    if (!edge || !arrow) continue

    const above = nodeCenters(drawn.svg)
    const below = nodeCenters(next.drawn.svg)
    const from = centerOf(above, edge.from)
    const to = centerOf(below, edge.to)
    if ([...above.values()].some((other) => other.y > from.y && sameColumn(other, from))) return last
    if ([...below.values()].some((other) => other.y < to.y && sameColumn(other, to))) return last
    const lane = bottom + gap / 2
    const target = { x: inset + to.x, y: tops[index + 1]! + to.y }
    const start = { x: inset + from.x + arrow.start.x, y: top + from.y + arrow.start.y }
    const end = { x: target.x + arrow.end.x, y: target.y + arrow.end.y }
    arrows += arrowSvg(arrow, elbow(start, end, lane), target)
    if (arrow.label) {
      const x = Math.max(arrow.label.width / 2 + 2, (start.x + end.x) / 2)
      width = Math.max(width, x + arrow.label.width / 2 + 2)
      labels += labelSvg(arrow.label, { x, y: lane })
    }
  }
  let height = tops.pop()! + (graph.boxes ? BOX_MARGIN : 0)
  let left = 0
  const edge = back === undefined ? undefined : graph.edges[back]!
  const targetRow = edge ? rows.findIndex(({ first, last }) => plan.pieces.slice(first, last + 1).flat().includes(edge.to)) : 0
  const lastRow = rows.length - 1
  // Within one row Pele has drawn the return arrow already.
  if (edge && targetRow !== lastRow) {
    const above = nodeCenters(rows[targetRow]!.drawn.svg)
    const below = nodeCenters(rows[lastRow]!.drawn.svg)
    const to = centerOf(above, edge.to)
    const from = below.get(escapeAttribute(edge.from))
    // The return arrow leaves the last row from below and comes in from the left, so both ways have to be clear.
    if (!from || [...below.values()].some((other) => other.y > from.y && sameColumn(other, from))) return undefined
    if ([...above.values()].some((other) => other.x < to.x && Math.abs(other.y - to.y) < 40)) return undefined
    const keep = new Set([edge.from, edge.to])
    const down = arrowParts(graph.draw(keep, "TB", back).svg, edge)
    const across = arrowParts(graph.draw(keep, "LR", back).svg, edge)
    const lane = height + Math.max(12, (down.label?.height ?? 0) / 2)
    left = -RETURN_MARGIN
    const target = { x: inset + to.x, y: tops[targetRow]! + to.y }
    const start = { x: inset + from.x + down.start.x, y: tops[lastRow]! + from.y + down.start.y }
    const end = { x: target.x + across.end.x, y: target.y + across.end.y }
    arrows += arrowSvg(across, returnPath(start, end, lane, left / 2), target)
    if (down.label) {
      const x = Math.max(down.label.width / 2 + 2, start.x / 2)
      width = Math.max(width, x + down.label.width / 2 + 2)
      labels += labelSvg(down.label, { x, y: lane })
    }
    height = lane + Math.max(8, (down.label?.height ?? 0) / 2 + 4)
  }
  height = Math.ceil(height)
  width = Math.ceil(width) - left
  const head = rows[0]!.drawn.svg
  const open = head.slice(0, head.indexOf(">") + 1)
    .replace(/ viewBox="[^"]*"/, ` viewBox="${left} 0 ${width} ${height}"`)
    .replace(/ width="[^"]*"/, ` width="${width}"`)
    .replace(/ height="[^"]*"/, ` height="${height}"`)
  const svg = `${open}${boxes && `<g class="pele-clusters">${boxes}</g>`}${body}`
    + `<g class="pele-edges" fill="none" stroke="var(--_l)" stroke-linecap="round">${arrows}</g>`
    + `<g class="pele-edge-labels" font-size="14">${labels}</g></svg>`
  return { svg, width, height }
}

interface BoxParts {
  open: string
  /** The box's own attributes, such as its fill. */
  attributes: string
  title: string
  /** Where the box Pele drew starts, its width, which is at least the title's, and its height above the steps. */
  x: number
  y: number
  width: number
  header: number
}

/** A subgraph's box as Pele draws it around one step. */
function partsOfBox(svg: string): BoxParts {
  const box = /(<g class="pele-cluster[ "][^>]*>)<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"([^>]*)\/>(.*?)<\/g>/.exec(svg)
  const step = [...nodeCenters(svg).values()][0]
  if (!box || !step) throw new Error("No box in the drawing")
  const [x, y, width] = box.slice(2, 5).map(Number) as [number, number, number]
  const lines = (box[7]!.match(/<text|<tspan[^>]* x=/g) ?? []).length
  return { open: box[1]!, attributes: box[6]!, title: box[7]!, x, y, width, header: lines === 0 ? BOX_PADDING : 16 + 20 * Math.max(1, lines) - ROW_PADDING }
}

function boxSvg(parts: BoxParts, at: { x: number; y: number; width: number; height: number }, titleAtRight: boolean): string {
  const shift = titleAtRight ? at.x + at.width - parts.x - parts.width : at.x - parts.x
  return `${parts.open}<rect x="${round(at.x)}" y="${round(at.y)}" width="${round(at.width)}" height="${round(at.height)}"${parts.attributes}/>`
    + `<g transform="translate(${round(shift)},${round(at.y - parts.y)})">${parts.title}</g></g>`
}

/** An arrow along `path` into the node centered at `target`. */
function arrowSvg(arrow: ArrowParts, path: string, target: Point): string {
  const markers = arrow.markers
    && `<g transform="translate(${round(target.x - arrow.target.x)},${round(target.y - arrow.target.y)})">${arrow.markers}</g>`
  return `${arrow.open}<path d="${path}"${arrow.line}/>${markers}</g>`
}

function labelSvg(label: ArrowLabel, center: Point): string {
  return `<g transform="translate(${round(center.x - label.x)},${round(center.y - label.y)})">${label.svg}</g>`
}

interface ArrowLabel {
  svg: string
  x: number
  y: number
  width: number
  height: number
}

interface ArrowParts {
  /** The edge's group tag, which carries its color, width and dashes. */
  open: string
  /** The line's own attributes. */
  line: string
  markers: string
  /** Where the line starts and ends, from the center of its node. */
  start: Point
  end: Point
  /** The center of the node the markers were drawn for. */
  target: Point
  label?: ArrowLabel
}

/** An arrow as Pele draws it between its two nodes alone, one above the other. */
function arrowParts(svg: string, edge: FoldEdge): ArrowParts {
  const centers = nodeCenters(svg)
  const source = centerOf(centers, edge.from)
  const target = centerOf(centers, edge.to)
  const group = /(<g class="pele-edge[ "][^>]*>)<path d="([^"]*)"([^>]*)\/>(.*?)<\/g>/.exec(svg)
  if (!group) throw new Error("No arrow in the drawing")
  const numbers = group[2]!.match(/-?\d*\.?\d+/g)!.map(Number)
  const label = /<g class="pele-edge-label"[^>]*><rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)".*?<\/g>/.exec(svg)
  const [x, y, width, height] = (label?.slice(1) ?? []).map(Number) as [number, number, number, number]
  return {
    open: group[1]!,
    line: group[3]!,
    markers: group[4]!,
    start: { x: numbers[0]! - source.x, y: numbers[1]! - source.y },
    end: { x: numbers.at(-2)! - target.x, y: numbers.at(-1)! - target.y },
    target,
    ...(label ? { label: { svg: label[0], x: x + width / 2, y: y + height / 2, width, height } } : {}),
  }
}

/** Down to the lane between two rows, along it, and down to the next step, with rounded corners. */
function elbow(start: Point, end: Point, lane: number): string {
  const distance = end.x - start.x
  if (Math.abs(distance) < 1) return `M${round(start.x)},${round(start.y)}L${round(end.x)},${round(end.y)}`
  const corner = Math.min(CORNER, Math.abs(distance) / 2, Math.abs(lane - start.y), Math.abs(end.y - lane))
  const side = Math.sign(distance) * corner
  return `M${round(start.x)},${round(start.y)}L${round(start.x)},${round(lane - corner)}`
    + `Q${round(start.x)},${round(lane)} ${round(start.x + side)},${round(lane)}`
    + `L${round(end.x - side)},${round(lane)}Q${round(end.x)},${round(lane)} ${round(end.x)},${round(lane + corner)}`
    + `L${round(end.x)},${round(end.y)}`
}

/** Down to a lane under the rows, left along it, up beside them and right into the first step. */
function returnPath(start: Point, end: Point, lane: number, side: number): string {
  return `M${round(start.x)},${round(start.y)}L${round(start.x)},${round(lane - CORNER)}Q${round(start.x)},${round(lane)} ${round(start.x - CORNER)},${round(lane)}`
    + `L${side + CORNER},${round(lane)}Q${side},${round(lane)} ${side},${round(lane - CORNER)}`
    + `L${side},${round(end.y + CORNER)}Q${side},${round(end.y)} ${side + CORNER},${round(end.y)}L${round(end.x)},${round(end.y)}`
}
