export interface IdentityValidationIssue {
  id: string
  path: Array<string | number>
}

/** Iteratively detects duplicate persisted element IDs without stack overflow. */
export function findDuplicateNodeIds(value: unknown): IdentityValidationIssue[] {
  if (!Array.isArray(value)) return []
  // Stack order is reversed so pop() preserves the recursive walk's
  // left-to-right document order and therefore stable duplicate paths.
  const pending: Array<{ node: unknown; path: Array<string | number> }> = value
    .map((node, index) => ({ node, path: [index] }))
    .reverse()
  const seen = new Map<string, Array<string | number>>()
  const duplicates: IdentityValidationIssue[] = []
  while (pending.length > 0) {
    const current = pending.pop()!
    if (!current.node || typeof current.node !== "object") continue
    const node = current.node as { id?: unknown; children?: unknown }
    if (typeof node.id === "string") {
      if (seen.has(node.id)) duplicates.push({ id: node.id, path: [...current.path, "id"] })
      else seen.set(node.id, current.path)
    }
    if (Array.isArray(node.children)) {
      for (let index = node.children.length - 1; index >= 0; index--) {
        pending.push({ node: node.children[index], path: [...current.path, "children", index] })
      }
    }
  }
  return duplicates
}
