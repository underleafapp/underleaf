import type { TRange } from "platejs"

interface Point { path: number[]; offset: number }
function childrenOf(node: unknown): unknown[] | null {
  return node !== null && typeof node === "object" && "children" in node && Array.isArray(node.children) ? node.children : null
}
function nodeAt(nodes: readonly unknown[], path: number[]): unknown {
  let node: unknown
  let children: readonly unknown[] = nodes
  for (const index of path) {
    node = children[index]
    children = childrenOf(node) ?? []
  }
  return node
}
function idOf(node: unknown): string | undefined {
  return node !== null && typeof node === "object" && "id" in node && typeof node.id === "string" ? node.id : undefined
}
function findId(nodes: readonly unknown[], id: string): number[] | undefined {
  const stack = nodes.map((node, index) => ({ node, path: [index] })).reverse()
  while (stack.length) {
    const item = stack.pop()!
    if (idOf(item.node) === id) return item.path
    const children = childrenOf(item.node)
    if (children) for (let index = children.length - 1; index >= 0; index--) stack.push({ node: children[index], path: [...item.path, index] })
  }
  return undefined
}
function relocatePoint(before: readonly unknown[], after: readonly unknown[], point: Point): Point | null {
  for (let length = point.path.length; length > 0; length--) {
    const id = idOf(nodeAt(before, point.path.slice(0, length)))
    if (!id) continue
    const found = findId(after, id)
    if (!found) return null
    const path = [...found, ...point.path.slice(length)]
    const node = nodeAt(after, path)
    if (!node || typeof node !== "object" || !("text" in node) || typeof node.text !== "string") return null
    return { path, offset: Math.min(point.offset, node.text.length) }
  }
  return null
}
/** Preserve a selection only when both native node anchors still exist. */
export function relocateRemoteSelection(before: readonly unknown[], after: readonly unknown[], selection: TRange | null): TRange | null {
  if (!selection) return null
  const anchor = relocatePoint(before, after, selection.anchor)
  const focus = relocatePoint(before, after, selection.focus)
  return anchor && focus ? { anchor, focus } : null
}
