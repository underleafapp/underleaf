/**
 * Footnote numbering. A Markdown footnote is a reference (`footnoteReference`,
 * inline) plus a `footnoteDefinition` block anywhere in the document.
 */

type Rec = Record<string, unknown>

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function identifierOf(node: Rec): string {
  return typeof node.identifier === "string" ? node.identifier : ""
}

export interface FootnoteCalls {
  /** Footnote number by identifier, in order of first reference (print's numbering). */
  numbers: ReadonlyMap<string, number>
  /** The first reference node of each identifier; later ones repeat its number without a new note. */
  first: ReadonlyMap<string, unknown>
}

const callsCache = new WeakMap<object, FootnoteCalls>()

/**
 * The numbers footnote calls show, by order of first reference.
 * Cached per value, so every call on screen shares one walk per change.
 */
export function footnoteCalls(value: readonly unknown[]): FootnoteCalls {
  const cached = callsCache.get(value)
  if (cached) return cached
  const numbers = new Map<string, number>()
  const first = new Map<string, unknown>()
  const visit = (node: unknown, depth: number) => {
    if (!isRecord(node) || depth > 256 || node.type === "footnoteDefinition") return
    if (node.type === "footnoteReference" || node.type === "footnote") {
      const identifier = identifierOf(node)
      if (identifier && !numbers.has(identifier)) {
        numbers.set(identifier, numbers.size + 1)
        first.set(identifier, node)
      }
      return
    }
    if (Array.isArray(node.children)) for (const child of node.children) visit(child, depth + 1)
  }
  for (const node of value) visit(node, 0)
  const calls = { numbers, first }
  callsCache.set(value, calls)
  return calls
}
