import type { DocumentContent } from "./schema"

export interface NativeElementLocation {
  type: string
  ancestors: readonly string[]
}

const STRUCTURAL_ELEMENT_TYPES = new Set([
  "table", "tr", "td", "th", "table_row", "table_cell", "table_header_cell",
  "column_group", "column", "li", "lic",
])

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

export function indexNativeElements(content: DocumentContent): Map<string, NativeElementLocation> {
  const elements = new Map<string, NativeElementLocation>()
  const pending: Array<{ value: unknown; ancestors: readonly string[] }> = content.map((value) => ({ value, ancestors: [] })).reverse()
  while (pending.length > 0) {
    const current = pending.pop()
    if (!current) continue
    const node = objectRecord(current.value)
    if (!node) continue
    const id = typeof node.id === "string" ? node.id : undefined
    const ancestors = id ? [...current.ancestors, id] : current.ancestors
    if (id && typeof node.type === "string") elements.set(id, { type: node.type, ancestors: current.ancestors })
    if (Array.isArray(node.children)) {
      for (let index = node.children.length - 1; index >= 0; index -= 1) {
        pending.push({ value: node.children[index], ancestors })
      }
    }
  }
  return elements
}

export function isStructuralElementType(type: string): boolean {
  return STRUCTURAL_ELEMENT_TYPES.has(type)
}

export function isElementReplacement(
  value: unknown,
  nodeId: string,
  existing: NativeElementLocation | undefined,
): value is DocumentContent[number] {
  const node = objectRecord(value)
  return !!existing && !!node && node.id === nodeId && node.type === existing.type && Array.isArray(node.children)
}

export function replaceNestedElement(
  nodes: readonly unknown[],
  nodeId: string,
  replacement: DocumentContent[number],
): { nodes: unknown[]; changed: boolean } {
  let changed = false
  const next = nodes.map((value) => {
    const node = objectRecord(value)
    if (!node) return value
    if (node.id === nodeId) {
      changed = true
      return replacement
    }
    if (!Array.isArray(node.children)) return value
    const nested = replaceNestedElement(node.children, nodeId, replacement)
    if (!nested.changed) return value
    changed = true
    return { ...node, children: nested.nodes }
  })
  return { nodes: next, changed }
}

export function removeNestedElements(nodes: readonly unknown[], removed: ReadonlySet<string>): unknown[] {
  const next: unknown[] = []
  for (const value of nodes) {
    const node = objectRecord(value)
    if (node && typeof node.id === "string" && removed.has(node.id)) continue
    if (node && Array.isArray(node.children)) {
      next.push({ ...node, children: removeNestedElements(node.children, removed) })
    } else {
      next.push(value)
    }
  }
  return next
}
