import { parse, render, type RenderOptions } from "pele"
import { foldPlan, type FoldEdge, type FoldPlan } from "./mermaid-fold-plan"
import { stackRows, type Drawn, type Foldable, type Row } from "./mermaid-rows"

/**
 * Lays a diagram out so its text can be read on a page. Mermaid puts a chain of
 * steps on one line however long it is, so ten steps come out 1,900 px wide and
 * shrink to 5 px text in the column. When the layout as written would be that
 * small, the diagram is tried in the other direction and, for flowcharts and
 * state diagrams, folded into rows read like lines of text: Pele draws each row,
 * and the arrow between two rows is drawn here.
 */

/** The room a diagram has on the page, in px, and the largest scale it is drawn at. */
interface Room {
  width: number
  height: number
  scale: number
}

/** The text column of an A4 page. An unsized diagram is drawn at most 10.5 cm tall and at 0.9 (`diagramMaxWidth` in the editor). */
const COLUMN: Room = { width: 640, height: (10.5 * 96) / 2.54, scale: 0.9 }
/** A diagram given about half the column fills that width, and may be as tall as the page. */
const HALF_COLUMN: Room = { width: 340, height: 800, scale: 1 }
/** Pele writes labels at 16 px; below this scale (12 px) another layout is worth trying. */
const READABLE_SCALE = 0.75
/** A layout other than the one written has to be clearly easier to read. */
const CLEARLY_BETTER = 1.25
/** Finding a cycle's return arrow plans the rows once for each arrow. */
const MAX_CYCLE_EDGES = 40

type Model = ReturnType<typeof parse>

export interface FitOptions extends RenderOptions {
  /** The diagram is drawn at about half the column's width. */
  narrow?: boolean
}

/** How rows are drawn: Pele's options, with the widest layout that suits the room as `maxWidth`. */
type Fit = RenderOptions & { room: Room; maxWidth: number }

function drawnScale({ width, height }: Drawn, room: Room): number {
  return Math.min(room.scale, room.width / width, room.height / height)
}

/** Draw Mermaid source, in the most readable layout when the one written would be too small. */
export function renderFitted(source: string, { narrow, ...options }: FitOptions): Drawn {
  const room = narrow ? HALF_COLUMN : COLUMN
  const fit: Fit = { ...options, room, maxWidth: Math.floor(room.width / room.scale) }
  const model = parse(source)
  let written: Drawn = render(model, options)
  if (written.width > fit.maxWidth) written = render(model, fit)
  if (drawnScale(written, room) >= READABLE_SCALE) return written

  let best = written
  for (const layout of [turned, folded]) {
    try {
      const drawn = layout(model, fit)
      if (!drawn) continue
      const needed = drawnScale(best, room) * (best === written ? CLEARLY_BETTER : 1)
      if (drawnScale(drawn, room) > needed) best = drawn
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
function turned(model: Model, options: Fit): Drawn | undefined {
  if (model.type !== "flowchart" && model.type !== "state" && model.type !== "class" && model.type !== "er") return undefined
  const direction = turnedDirection(model.direction)
  if (!direction) return undefined
  const draw = () => render(model, options)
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

function flowchartGraph(model: FlowModel, options: Fit): Foldable {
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
    }, () => render(model, options)),
  }
}

/**
 * The same flowchart with its subgraphs open, so a long one can run over several rows inside its box.
 * Not for subgraphs within subgraphs, or arrows to a whole subgraph.
 */
function openedGraph(model: FlowModel, options: Fit): Foldable | undefined {
  const { nodes, edges, subgraphs } = model
  const ids = new Set(subgraphs.map(({ id }) => id))
  if (ids.size === 0 || edges.some(({ start, end }) => ids.has(start) || ids.has(end))) return undefined
  if (subgraphs.some((group) => group.nodes.length === 0 || group.nodes.some((id) => ids.has(id)))) return undefined
  const closed = flowchartGraph(model, options)
  return {
    ...closed,
    vertices: [...nodes.keys()].filter((id) => !ids.has(id)),
    together: [],
    boxes: {
      of: new Map(subgraphs.flatMap(({ id, nodes: members }) => members.map((member): [string, string] => [member, id]))),
      draw: (id) => {
        const group = subgraphs.find((candidate) => candidate.id === id)!
        const member = group.nodes[0]!
        return withModel(model, {
          direction: "LR",
          nodes: new Map([...nodes].filter(([node]) => node === member)),
          edges: [],
          subgraphs: [{ ...group, nodes: [member] }],
        }, () => render(model, options))
      },
    },
  }
}

/** What Pele draws a state diagram from. It is on the parsed model, but not in Pele's public types. */
interface StateGraph {
  nodes: { id: string; isGroup: boolean; parentId?: string }[]
  edges: { start: string; end: string; pattern?: "dashed" }[]
}

function stateGraph(model: StateModel & { graph: StateGraph }, options: Fit): Foldable {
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
    }, () => render(model, options)),
  }
}

/** A state diagram's direction is one of its statements, and the only one read once it is parsed. */
function inDirection(value: "LR" | "TB"): StateModel["rootDoc"] {
  return [{ stmt: "dir", value }]
}

/** The diagram as rows of steps, when it is mostly one chain. */
function folded(model: Model, options: Fit): Drawn | undefined {
  if (model.type !== "flowchart" && model.type !== "state") return undefined
  if (!turnedDirection(model.direction)) return undefined
  const whole = foldGraph(model.type === "flowchart" ? flowchartGraph(model, options) : stateGraph(model as StateModel & { graph: StateGraph }, options), options)
  if (model.type !== "flowchart" || (whole && drawnScale(whole, options.room) >= READABLE_SCALE)) return whole
  const split = foldGraph(openedGraph(model, options), options)
  return split && (!whole || drawnScale(split, options.room) > drawnScale(whole, options.room)) ? split : whole
}

function foldGraph(graph: Foldable | undefined, { room, maxWidth }: Fit): Drawn | undefined {
  if (!graph) return undefined
  const straight = foldPlan(graph.vertices, graph.together, graph.edges)
  const drawings = [straight && foldRows(graph, straight, maxWidth), foldCycle(graph, straight, maxWidth)].filter((drawn) => drawn !== undefined)
  return drawings.sort((a, b) => drawnScale(b, room) - drawnScale(a, room))[0]
}

/**
 * A cycle has no arrow that alone joins two parts. Without its return arrow, the one from a late step
 * back to an early one, it is a chain; that arrow is then drawn around the rows.
 */
function foldCycle(graph: Foldable, straight: FoldPlan | undefined, maxWidth: number): Drawn | undefined {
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
  return best && foldRows(graph, best.plan, maxWidth, best.back)
}

function foldRows(graph: Foldable, plan: FoldPlan, maxWidth: number, back?: number): Drawn | undefined {
  const boxes = pieceBoxes(graph, plan)
  if (!boxes) return undefined
  // An arrow leaves its row downwards; where another step is in the way, that arrow stays inside a row.
  const kept = new Set<number>()
  for (;;) {
    const rows = packRows(graph, plan, boxes, kept, maxWidth)
    if (!rows || rows.length < 2) return undefined
    const result = stackRows(graph, plan, rows, back)
    if (typeof result !== "number") return result
    kept.add(result)
  }
}

/** The box each piece is in, or nothing when a box could not be drawn around whole rows. */
function pieceBoxes(graph: Foldable, plan: FoldPlan): (string | undefined)[] | undefined {
  const boxes: (string | undefined)[] = []
  for (const piece of plan.pieces) {
    const [box, ...others] = new Set(piece.map((id) => graph.boxes?.of.get(id)))
    if (others.length > 0) return undefined
    if (box !== undefined && box !== boxes.at(-1) && boxes.includes(box)) return undefined
    boxes.push(box)
  }
  return boxes
}

/** Rows no wider than the page, as few as will do and about equally wide. */
function packRows(graph: Foldable, plan: FoldPlan, boxes: (string | undefined)[], kept: ReadonlySet<number>, maxWidth: number): Row[] | undefined {
  // A row is inside one box or outside them all.
  if ([...kept].some((index) => boxes[index] !== boxes[index + 1])) return undefined
  const drawings = new Map<string, Drawn>()
  const drawRow = (first: number, last: number): Row => {
    const key = `${first}-${last}`
    let drawn = drawings.get(key)
    if (!drawn) drawings.set(key, drawn = graph.draw(new Set(plan.pieces.slice(first, last + 1).flat()), "LR"))
    return { first, last, drawn, box: boxes[first] }
  }
  const pack = (start: number, end: number, limit: number): Row[] => {
    const rows: Row[] = []
    for (let index = start; index < end; index++) {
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
  const rows: Row[] = []
  for (let start = 0; start < boxes.length;) {
    let end = start + 1
    while (end < boxes.length && boxes[end] === boxes[start]) end++
    let balanced = pack(start, end, maxWidth)
    // A tighter limit with as many rows moves steps down from the full rows, so no step is left alone on the last one.
    for (let limit = maxWidth - 40; limit >= maxWidth / 3; limit -= 40) {
      const tighter = pack(start, end, limit)
      if (tighter.length > balanced.length) break
      balanced = tighter
    }
    rows.push(...balanced)
    start = end
  }
  return rows
}
