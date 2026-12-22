/** Finds where a diagram that is mostly one chain can be broken into rows. */

export interface FoldEdge {
  from: string
  to: string
  /** Whether this edge may run from one row to the next. */
  cuttable: boolean
}

export interface FoldPlan {
  /** The diagram in reading order; a row holds one or more pieces that follow each other. */
  pieces: string[][]
  /** The index of the one edge from each piece to the next; undefined where nothing joins them. */
  links: (number | undefined)[]
}

/** The largest graph worth folding; finding the places to cut takes time quadratic in its edges. */
const MAX_EDGES = 200
/** The share of the steps the chain must hold: a tree cut into rows would read worse than a small tree. */
const CHAIN_SHARE = 0.6

class Sets {
  private readonly parent = new Map<string, string>()

  find(id: string): string {
    let root = id
    for (let next = this.parent.get(root); next !== undefined; next = this.parent.get(root)) root = next
    return root
  }

  join(a: string, b: string): boolean {
    const from = this.find(a)
    const to = this.find(b)
    if (from === to) return false
    this.parent.set(from, to)
    return true
  }
}

export function foldPlan(
  vertices: readonly string[],
  together: readonly (readonly [string, string])[],
  edges: readonly FoldEdge[],
  /** An edge to leave out of the plan, by index. */
  leaveOut?: number,
): FoldPlan | undefined {
  if (edges.length > MAX_EDGES) return undefined

  // An edge can be cut when nothing else joins its two sides, so only that one arrow crosses between rows.
  const isOnlyWay = (cut: number): boolean => {
    const sides = new Sets()
    for (const [a, b] of together) sides.join(a, b)
    edges.forEach(({ from, to }, index) => { if (index !== cut && index !== leaveOut) sides.join(from, to) })
    return sides.find(edges[cut]!.from) !== sides.find(edges[cut]!.to)
  }
  const cuts = edges.flatMap(({ cuttable }, index) => cuttable && index !== leaveOut && isOnlyWay(index) ? [index] : [])
  const cutSet = new Set(cuts)
  const blocks = new Sets()
  for (const [a, b] of together) blocks.join(a, b)
  edges.forEach(({ from, to }, index) => { if (!cutSet.has(index) && index !== leaveOut) blocks.join(from, to) })

  const size = new Map<string, number>()
  for (const id of vertices) size.set(blocks.find(id), (size.get(blocks.find(id)) ?? 0) + 1)
  const outgoing = new Map<string, number[]>()
  for (const cut of cuts) {
    const from = blocks.find(edges[cut]!.from)
    outgoing.set(from, [...(outgoing.get(from) ?? []), cut])
  }

  // Between blocks the cuts form a forest, so the chain with the most steps from each block is well defined.
  const chains = new Map<string, { steps: number; cuts: number[] }>()
  const chainFrom = (block: string): { steps: number; cuts: number[] } => {
    const known = chains.get(block)
    if (known) return known
    let best = { steps: 0, cuts: [] as number[] }
    for (const cut of outgoing.get(block) ?? []) {
      const rest = chainFrom(blocks.find(edges[cut]!.to))
      if (rest.steps > best.steps) best = { steps: rest.steps, cuts: [cut, ...rest.cuts] }
    }
    const chain = { steps: best.steps + size.get(block)!, cuts: best.cuts }
    chains.set(block, chain)
    return chain
  }

  // One chain for each part of the diagram that nothing joins to the others.
  const parts = new Sets()
  for (const [a, b] of together) parts.join(a, b)
  edges.forEach(({ from, to }, index) => { if (index !== leaveOut) parts.join(from, to) })
  const longest = new Map<string, { block: string; steps: number; cuts: number[] }>()
  for (const id of vertices) {
    const block = blocks.find(id)
    const chain = chainFrom(block)
    const part = parts.find(id)
    if (chain.steps > (longest.get(part)?.steps ?? 0)) longest.set(part, { block, ...chain })
  }
  const steps = [...longest.values()].reduce((total, chain) => total + chain.steps, 0)
  if (steps < vertices.length * CHAIN_SHARE) return undefined

  // Side branches stay with the step they leave from.
  const chainCuts = new Set([...longest.values()].flatMap((chain) => chain.cuts))
  for (const cut of cuts) if (!chainCuts.has(cut)) blocks.join(edges[cut]!.from, edges[cut]!.to)
  const members = new Map<string, string[]>()
  for (const id of vertices) members.set(blocks.find(id), [...(members.get(blocks.find(id)) ?? []), id])

  const plan: FoldPlan = { pieces: [], links: [] }
  for (const chain of longest.values()) {
    plan.pieces.push(members.get(blocks.find(chain.block))!)
    for (const cut of chain.cuts) {
      plan.links.push(cut)
      plan.pieces.push(members.get(blocks.find(edges[cut]!.to))!)
    }
    plan.links.push(undefined)
  }
  return plan.pieces.length > 1 ? plan : undefined
}
