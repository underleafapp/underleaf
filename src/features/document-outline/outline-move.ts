/** Reordering the document from its outline: which top-level blocks an entry carries, and where they land. */

import { nodeId, nodeType } from "@/editor/document/node-utils"

export const HEADING_LEVELS: Readonly<Record<string, number>> = { h1: 0, h2: 1, h3: 2, h4: 3, h5: 3, h6: 3, heading: 0 }

export interface OutlineMove {
  /** First top-level index that moves. */
  start: number
  /** Last top-level index that moves (inclusive). */
  end: number
  /** Index, in the document after the moved blocks are taken out, where they go back in. */
  to: number
}

function headingLevel(node: unknown): number | undefined {
  const type = nodeType(node, "p")
  return Object.hasOwn(HEADING_LEVELS, type) ? HEADING_LEVELS[type] : undefined
}

function indexOfId(nodes: readonly unknown[], id: string): number {
  return nodes.findIndex((node, index) => (nodeId(node) ?? `block-${index}`) === id)
}

/**
 * The blocks an outline entry stands for: a heading carries its section (up to
 * the next heading at its level or above), an object only itself.
 */
export function outlineEntryRange(nodes: readonly unknown[], id: string): { start: number; end: number } | null {
  const start = indexOfId(nodes, id)
  if (start < 0) return null
  const level = headingLevel(nodes[start])
  if (level === undefined) return { start, end: start }
  let end = start
  for (let index = start + 1; index < nodes.length; index++) {
    const next = headingLevel(nodes[index])
    if (next !== undefined && next <= level) break
    end = index
  }
  return { start, end }
}

/**
 * Moving the entry `fromId` to just before the entry `beforeId`, or to the end
 * of the document when `beforeId` is null. Null when nothing would change or
 * the drop lands inside the moved section itself.
 */
export function planOutlineMove(nodes: readonly unknown[], fromId: string, beforeId: string | null): OutlineMove | null {
  const range = outlineEntryRange(nodes, fromId)
  if (!range) return null
  const target = beforeId === null ? nodes.length : indexOfId(nodes, beforeId)
  if (target < 0) return null
  if (target >= range.start && target <= range.end + 1) return null
  const length = range.end - range.start + 1
  return { ...range, to: target > range.end ? target - length : target }
}
