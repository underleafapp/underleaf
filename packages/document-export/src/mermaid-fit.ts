import { parse, render, type RenderOptions } from "pele"
import { foldPlan, type FoldEdge, type FoldPlan } from "./mermaid-fold-plan"

/**
 * Lays a diagram out so its text can be read on a page. Mermaid puts a chain of
 * steps on one line however long it is, so ten steps come out 1,900 px wide and
 * shrink to 5 px text in the column. When the layout as written would be that
 * small, the diagram is tried in the other direction and, for flowcharts and
 * state diagrams, folded into rows read like lines of text: Pele draws each row,
 * and the arrow between two rows is drawn here.
 */

/** The text column of an A4 page, in px. */
const COLUMN_WIDTH = 640
/** An unsized diagram is drawn at most this tall (10.5 cm) and at this scale (`diagramMaxWidth` in the editor). */
const DRAWN_HEIGHT = (10.5 * 96) / 2.54
const DRAWN_SCALE = 0.9
/** Pele writes labels at 16 px; below this scale (12 px) another layout is worth trying. */
const READABLE_SCALE = 0.75
/** A layout other than the one written has to be clearly easier to read. */
const CLEARLY_BETTER = 1.25
const LAYOUT_WIDTH = Math.floor(COLUMN_WIDTH / DRAWN_SCALE)
const ROW_GAP = 28
const CORNER = 8
/** Room left of the rows for a cycle's return arrow. */
const RETURN_MARGIN = 24
/** Finding a cycle's return arrow plans the rows once for each arrow. */
const MAX_CYCLE_EDGES = 40

export interface Drawn {
  svg: string
  width: number
  height: number
}

type Model = ReturnType<typeof parse>

/** What a fold needs of a diagram kind: its graph, and a way to draw part of it. */
interface Foldable {
  vertices: string[]
  /** Vertices that stay together, such as a subgraph and its nodes. */
  together: [string, string][]
  edges: FoldEdge[]
  /** Draw only these vertices, with the edges between them, or only one edge. */
  draw(keep: ReadonlySet<string>, direction: "LR" | "TB", onlyEdge?: number): Drawn
}

function drawnScale({ width, height }: Drawn): number {
  return Math.min(DRAWN_SCALE, COLUMN_WIDTH / width, DRAWN_HEIGHT / height)
}

/** Draw Mermaid source, in the most readable layout when the one written would be too small. */
export function renderFitted(source: string, options: RenderOptions): Drawn {
  const model = parse(source)
  let written: Drawn = render(model, options)
  if (written.width > LAYOUT_WIDTH) written = render(model, { ...options, maxWidth: LAYOUT_WIDTH })
  if (drawnScale(written) >= READABLE_SCALE) return written

  let best = written
  for (const layout of [turned, folded]) {
    try {
      const drawn = layout(model, options)
      if (!drawn) continue
      const needed = drawnScale(best) * (best === written ? CLEARLY_BETTER : 1)
      if (drawnScale(drawn) > needed) best = drawn
    } catch {
      // A diagram that can't be laid out another way keeps the layout it was written with.
    }
  }
  return best
}

function turnedDirection(direction: unknown): "LR" | "TB" | undefined {
  if (direction === "LR") return "TB"
  return direction === "TB" || direction === "TD" ? "LR" : undefined
}

/** The whole diagram in the other direction. */
function turned(model: Model, options: RenderOptions): Drawn | undefined {
  if (model.type !== "flowchart" && model.type !== "state" && model.type !== "class" && model.type !== "er") return undefined
  const direction = turnedDirection(model.direction)
  if (!direction) return undefined
  const draw = () => render(model, { ...options, maxWidth: LAYOUT_WIDTH })
  return model.type === "state"
    ? withModel(model, { rootDoc: inDirection(direction) }, draw)
    : withModel(model, { direction }, draw)
}

/** Pele only draws the object `parse` returned, so a variant is that object with some fields replaced meanwhile. */
function withModel<M extends Model>(model: M, fields: Partial<M>, draw: () => Drawn): Drawn {
  const before = Object.fromEntries(Object.keys(fields).map((key) => [key, model[key as keyof M]]))
  Object.assign(model, fields)
  try {
    return draw()
  } finally {
    Object.assign(model, before)
  }
}

type FlowModel = Extract<Model, { type: "flowchart" }>
type StateModel = Extract<Model, { type: "state" }>

function flowchartGraph(model: FlowModel, options: RenderOptions): Foldable {
  const { nodes, edges, subgraphs } = model
  const groups = new Set(subgraphs.map(({ id }) => id))
  return {
    vertices: [...new Set([...nodes.keys(), ...groups])],
    together: subgraphs.flatMap(({ id, nodes: members }) => members.map((member): [string, string] => [id, member])),
    edges: edges.map(({ start, end, type, stroke }) => ({
      from: start, to: end,
      cuttable: !groups.has(start) && !groups.has(end) && !type?.startsWith("double") && stroke !== "invisible",
    })),
    draw: (keep, direction, onlyEdge) => withModel(model, {
      direction,
      nodes: new Map([...nodes].filter(([id]) => keep.has(id))),
      edges: onlyEdge === undefined ? edges.filter(({ start, end }) => keep.has(start) && keep.has(end)) : [edges[onlyEdge]!],
      subgraphs: subgraphs.filter(({ id }) => keep.has(id)),
    }, () => render(model, { ...options, maxWidth: LAYOUT_WIDTH })),
  }
}

/** What Pele draws a state diagram from. It is on the parsed model, but not in Pele's public types. */
interface StateGraph {
  nodes: { id: string; isGroup: boolean; parentId?: string }[]
  edges: { start: string; end: string; pattern?: "dashed" }[]
}

function stateGraph(model: StateModel & { graph: StateGraph }, options: RenderOptions): Foldable {
  const { nodes, edges } = model.graph
  const groups = new Set(nodes.flatMap(({ id, isGroup }) => isGroup ? [id] : []))
  return {
    vertices: nodes.map(({ id }) => id),
    together: nodes.flatMap(({ id, parentId }): [string, string][] => parentId ? [[parentId, id]] : []),
    edges: edges.map(({ start, end, pattern }) => ({
      // A dashed line ties a note to its state.
      from: start, to: end, cuttable: !groups.has(start) && !groups.has(end) && pattern === undefined,
    })),
    draw: (keep, direction, onlyEdge) => withModel(model, {
      rootDoc: inDirection(direction),
      graph: {
        nodes: nodes.filter(({ id }) => keep.has(id)),
        edges: onlyEdge === undefined ? edges.filter(({ start, end }) => keep.has(start) && keep.has(end)) : [edges[onlyEdge]!],
      },
    }, () => render(model, { ...options, maxWidth: LAYOUT_WIDTH })),
  }
}

/** A state diagram's direction is one of its statements, and the only one read once it is parsed. */
function inDirection(value: "LR" | "TB"): StateModel["rootDoc"] {
  return [{ stmt: "dir", value }]
}

/** The diagram as rows of steps, when it is mostly one chain. */
function folded(model: Model, options: RenderOptions): Drawn | undefined {
  if (model.type !== "flowchart" && model.type !== "state") return undefined
  if (!turnedDirection(model.direction)) return undefined
  const graph = model.type === "flowchart" ? flowchartGraph(model, options) : stateGraph(model as StateModel & { graph: StateGraph }, options)
  const straight = foldPlan(graph.vertices, graph.together, graph.edges)
  const drawings = [straight && foldRows(graph, straight), foldCycle(graph, straight)].filter((drawn) => drawn !== undefined)
  return drawings.sort((a, b) => drawnScale(b) - drawnScale(a))[0]
}

/**
 * A cycle has no arrow that alone joins two parts. Without its return arrow, the one from a late step
 * back to an early one, it is a chain; that arrow is then drawn around the rows.
 */
function foldCycle(graph: Foldable, straight: FoldPlan | undefined): Drawn | undefined {
  if (graph.edges.length > MAX_CYCLE_EDGES) return undefined
  // The return arrow is the one that points furthest back in the order the steps were written.
  const order = new Map(graph.vertices.map((id, index) => [id, index]))
  const jump = ({ from, to }: FoldEdge) => order.get(from)! - order.get(to)!
  const returns = graph.edges.flatMap((edge, back) => edge.cuttable && jump(edge) > 0 ? [{ back, ...edge }] : [])
    .sort((a, b) => jump(b) - jump(a))
  let best: { plan: FoldPlan; back: number } | undefined
  for (const { back, from, to } of returns) {
    const plan = foldPlan(graph.vertices, graph.together, graph.edges, back)
    if (!plan || plan.pieces.length <= ((best?.plan ?? straight)?.pieces.length ?? 0)) continue
    const pieceOf = (id: string) => plan.pieces.findIndex((piece) => piece.includes(id))
    if (pieceOf(from) > pieceOf(to)) best = { plan, back }
  }
  return best && foldRows(graph, best.plan, best.back)
}

function foldRows(graph: Foldable, plan: FoldPlan, back?: number): Drawn | undefined {
  // An arrow leaves its row downwards; where another step is in the way, that arrow stays inside a row.
  const kept = new Set<number>()
  for (;;) {
    const rows = packRows(graph, plan, kept)
    if (rows.length < 2) return undefined
    const result = stackRows(graph, plan, rows, back)
    if (typeof result !== "number") return result
    kept.add(result)
  }
}

interface Row {
  first: number
  last: number
  drawn: Drawn
}

/** Rows no wider than the page, as few as will do and about equally wide. */
function packRows(graph: Foldable, plan: FoldPlan, kept: ReadonlySet<number>): Row[] {
  const drawings = new Map<string, Drawn>()
  const drawRow = (first: number, last: number): Row => {
    const key = `${first}-${last}`
    let drawn = drawings.get(key)
    if (!drawn) drawings.set(key, drawn = graph.draw(new Set(plan.pieces.slice(first, last + 1).flat()), "LR"))
    return { first, last, drawn }
  }
  const pack = (limit: number): Row[] => {
    const rows: Row[] = []
    for (let index = 0; index < plan.pieces.length; index++) {
      // Pieces joined by an arrow that can't leave its row come as one.
      const first = index
      while (kept.has(index)) index++
      const current = rows[rows.length - 1]
      const longer = current && drawRow(current.first, index)
      if (longer && longer.drawn.width <= limit) rows[rows.length - 1] = longer
      else rows.push(drawRow(first, index))
    }
    return rows
  }
  let rows = pack(LAYOUT_WIDTH)
  // A tighter limit with as many rows moves steps down from the full rows, so no step is left alone on the last one.
  for (let limit = LAYOUT_WIDTH - 40; limit >= LAYOUT_WIDTH / 3; limit -= 40) {
    const tighter = pack(limit)
    if (tighter.length > rows.length) break
    rows = tighter
  }
  return rows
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
function stackRows(graph: Foldable, plan: FoldPlan, rows: Row[], back?: number): Drawn | number | undefined {
  let body = ""
  let arrows = ""
  let labels = ""
  let top = 0
  const tops: number[] = []
  let width = Math.max(...rows.map(({ drawn }) => drawn.width))
  for (const [index, { last, drawn }] of rows.entries()) {
    body += index === 0 ? innerSvg(drawn.svg) : `<g transform="translate(0,${round(top)})">${innerSvg(drawn.svg)}</g>`
    tops.push(top)
    const bottom = top + drawn.height
    top = bottom + ROW_GAP
    const next = rows[index + 1]
    const link = plan.links[last]
    if (!next || link === undefined) continue

    const edge = graph.edges[link]!
    const above = nodeCenters(drawn.svg)
    const below = nodeCenters(next.drawn.svg)
    const from = centerOf(above, edge.from)
    const to = centerOf(below, edge.to)
    if ([...above.values()].some((other) => other.y > from.y && sameColumn(other, from))) return last
    if ([...below.values()].some((other) => other.y < to.y && sameColumn(other, to))) return last

    const arrow = arrowParts(graph.draw(new Set([edge.from, edge.to]), "TB", link).svg, edge)
    if (arrow.label) top = bottom + Math.max(ROW_GAP, arrow.label.height + 12)
    const lane = (bottom + top) / 2
    const start = { x: from.x + arrow.start.x, y: bottom - drawn.height + from.y + arrow.start.y }
    const end = { x: to.x + arrow.end.x, y: top + to.y + arrow.end.y }
    arrows += arrowSvg(arrow, elbow(start, end, lane), { x: to.x, y: top + to.y })
    if (arrow.label) {
      const x = Math.max(arrow.label.width / 2 + 2, (start.x + end.x) / 2)
      width = Math.max(width, x + arrow.label.width / 2 + 2)
      labels += labelSvg(arrow.label, { x, y: lane })
    }
  }
  let height = top - ROW_GAP
  let left = 0
  const edge = back === undefined ? undefined : graph.edges[back]!
  const target = edge ? rows.findIndex(({ first, last }) => plan.pieces.slice(first, last + 1).flat().includes(edge.to)) : 0
  const lastRow = rows.length - 1
  // Within one row Pele has drawn the return arrow already.
  if (edge && target !== lastRow) {
    const above = nodeCenters(rows[target]!.drawn.svg)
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
    const side = left / 2
    const start = { x: from.x + down.start.x, y: tops[lastRow]! + from.y + down.start.y }
    const end = { x: to.x + across.end.x, y: tops[target]! + to.y + across.end.y }
    const path = `M${round(start.x)},${round(start.y)}L${round(start.x)},${round(lane - CORNER)}Q${round(start.x)},${round(lane)} ${round(start.x - CORNER)},${round(lane)}`
      + `L${side + CORNER},${round(lane)}Q${side},${round(lane)} ${side},${round(lane - CORNER)}`
      + `L${side},${round(end.y + CORNER)}Q${side},${round(end.y)} ${side + CORNER},${round(end.y)}L${round(end.x)},${round(end.y)}`
    arrows += arrowSvg(across, path, { x: to.x, y: tops[target]! + to.y })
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
  const svg = `${open}${body}<g class="pele-edges" fill="none" stroke="var(--_l)" stroke-linecap="round">${arrows}</g>`
    + `<g class="pele-edge-labels" font-size="14">${labels}</g></svg>`
  return { svg, width, height }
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
