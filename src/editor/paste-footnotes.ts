import type { Descendant } from 'platejs'

type Node = { type?: unknown; identifier?: unknown; children?: unknown }

function walk(nodes: readonly unknown[], visit: (node: Node) => void): void {
  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue
    visit(node as Node)
    const children = (node as Node).children
    if (Array.isArray(children)) walk(children, visit)
  }
}

/** The footnote labels a document (or fragment) defines. */
export function definedFootnotes(nodes: readonly unknown[]): Set<string> {
  const found = new Set<string>()
  walk(nodes, (node) => {
    if (node.type === 'footnoteDefinition' && typeof node.identifier === 'string') found.add(node.identifier)
  })
  return found
}

function relabel(nodes: readonly Descendant[], renamed: Map<string, string>): Descendant[] {
  return nodes.map((node) => {
    if (!node || typeof node !== 'object' || !('children' in node)) return node
    const element = node as Descendant & Node
    const label = typeof element.identifier === 'string' ? renamed.get(element.identifier) : undefined
    const next = label && (element.type === 'footnoteDefinition' || element.type === 'footnoteReference') ? { ...element, identifier: label } : element
    return { ...next, children: relabel(element.children as Descendant[], renamed) } as Descendant
  })
}

/**
 * A pasted passage that brings its own footnotes (marks and their notes) gets new labels where the document already
 * has notes with those labels, so the copy's notes don't collide with the original's (they printed as "n1", "n2").
 * Marks pasted without their note keep pointing at the note the document has.
 */
export function relabelPastedFootnotes(fragment: Descendant[], documentNodes: readonly unknown[]): Descendant[] {
  const pastedNotes = definedFootnotes(fragment)
  if (pastedNotes.size === 0) return fragment
  const taken = definedFootnotes(documentNodes)
  for (const label of pastedNotes) taken.add(label)
  const renamed = new Map<string, string>()
  let next = 1
  for (const label of pastedNotes) {
    if (!definedFootnotes(documentNodes).has(label)) continue
    while (taken.has(String(next))) next += 1
    renamed.set(label, String(next))
    taken.add(String(next))
  }
  return renamed.size === 0 ? fragment : relabel(fragment, renamed)
}
