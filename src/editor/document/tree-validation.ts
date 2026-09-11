export const MAX_CONTENT_NODE_COUNT = 10_000
export const MAX_CONTENT_DEPTH = 100

export interface TreeValidationIssue {
  message: string
  path: Array<string | number>
}

/** Iterative structural walk used before recursive Zod parsing. */
export function findTreeBoundsIssue(
  value: unknown,
  limits: { maxNodes?: number; maxDepth?: number } = {},
): TreeValidationIssue | null {
  if (!Array.isArray(value)) return null
  const maxNodes = limits.maxNodes ?? MAX_CONTENT_NODE_COUNT
  const maxDepth = limits.maxDepth ?? MAX_CONTENT_DEPTH
  const pending: Array<{ node: unknown; depth: number; path: Array<string | number> }> = value.map((node, index) => ({
    node,
    depth: 0,
    path: [index],
  }))
  let count = 0
  while (pending.length > 0) {
    const current = pending.pop()!
    count += 1
    if (count > maxNodes) {
      return { message: `Content exceeds the maximum of ${maxNodes} nodes`, path: current.path }
    }
    if (current.depth > maxDepth) {
      return { message: `Content exceeds the maximum nesting depth of ${maxDepth}`, path: current.path }
    }
    if (!current.node || typeof current.node !== "object") continue
    const children = (current.node as { children?: unknown }).children
    if (!Array.isArray(children)) continue
    for (let index = children.length - 1; index >= 0; index--) {
      pending.push({ node: children[index], depth: current.depth + 1, path: [...current.path, "children", index] })
    }
  }
  return null
}
