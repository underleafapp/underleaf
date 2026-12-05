import type { Value } from "platejs"

/**
 * Footnotes for the print engine. Markdown footnotes are a reference
 * (`footnoteReference`, inline) plus a `footnoteDefinition` block anywhere in
 * the document. A float needs its text where the call is, so before
 * rendering, every first reference becomes an inline `ul-footnote` node that
 * carries the definition's inline content, later references to the same
 * footnote become `ul-footnote-again` (the same number, no new note, as
 * LaTeX does), and definitions are dropped.
 *
 * Numbers follow the order of first reference. Subtrees with no footnote are
 * returned unchanged (same objects), so identity-keyed numbering such as
 * `ReferenceNumbering.headingNumbers` still matches.
 */

export const FOOTNOTE_KEY = "ul-footnote"
export const FOOTNOTE_AGAIN_KEY = "ul-footnote-again"

type Rec = Record<string, unknown>

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function identifierOf(node: Rec): string {
  return typeof node.identifier === "string" ? node.identifier : ""
}

/** Inline content of a definition: its paragraphs (and the paragraphs inside lists or quotes) joined by spaces. */
function inlineContent(definition: Rec): unknown[] {
  const out: unknown[] = []
  const visitBlock = (block: unknown, depth: number) => {
    if (!isRecord(block) || depth > 64) return
    const children = Array.isArray(block.children) ? block.children : []
    const inline = children.every((child) => isRecord(child) && (typeof child.text === "string" || isInlineType(String(child.type ?? ""))))
    if (inline) {
      if (out.length > 0) out.push({ text: " " })
      out.push(...children)
    } else for (const child of children) visitBlock(child, depth + 1)
  }
  for (const block of Array.isArray(definition.children) ? definition.children : []) visitBlock(block, 0)
  return out.length > 0 ? out : [{ text: "" }]
}

const INLINE_TYPES = new Set(["a", "inline_equation", "ref", "cite", "date", "mention", "footnoteReference", "footnote", FOOTNOTE_AGAIN_KEY])
function isInlineType(type: string): boolean {
  return INLINE_TYPES.has(type)
}

export interface FootnoteResult {
  value: Value
  /** Footnote number by identifier, in order of first reference. */
  numbers: ReadonlyMap<string, number>
  /** Identifiers referenced without a definition. */
  missing: readonly string[]
}

export function prepareFootnotes(value: Value): FootnoteResult {
  const definitions = new Map<string, Rec>()
  const collect = (node: unknown, depth: number) => {
    if (!isRecord(node) || depth > 256) return
    if (node.type === "footnoteDefinition") {
      const identifier = identifierOf(node)
      if (identifier && !definitions.has(identifier)) definitions.set(identifier, node)
      return
    }
    if (Array.isArray(node.children)) for (const child of node.children) collect(child, depth + 1)
  }
  for (const node of value) collect(node, 0)

  const numbers = new Map<string, number>()
  const missing: string[] = []
  let anonymous = 0

  const transform = (node: unknown, depth: number): unknown => {
    if (!isRecord(node) || depth > 256) return node
    if (node.type === "footnoteReference" || node.type === "footnote") {
      const identifier = identifierOf(node)
      const key = identifier || `\u0000anonymous-${(anonymous += 1)}`
      const known = numbers.get(key)
      if (known !== undefined) return { type: FOOTNOTE_AGAIN_KEY, id: node.id, n: known, children: [{ text: "" }] }
      const n = numbers.size + 1
      numbers.set(key, n)
      const definition = identifier ? definitions.get(identifier) : undefined
      if (!definition && identifier) missing.push(identifier)
      // An inline `footnote` node carries fallback content; a bare reference shows its identifier.
      const fallback = node.type === "footnote" && Array.isArray(node.children) && node.children.length > 0
        ? node.children
        : [{ text: identifier || "Missing footnote" }]
      const children = definition ? inlineContent(definition) : fallback
      return { type: FOOTNOTE_KEY, id: node.id, n, identifier, children: transformChildren(children, depth + 1) ?? children }
    }
    if (!Array.isArray(node.children)) return node
    const children = transformChildren(node.children, depth + 1)
    return children ? { ...node, children } : node
  }

  /** New array when something changed, otherwise undefined. */
  const transformChildren = (children: unknown[], depth: number): unknown[] | undefined => {
    let changed = false
    const out: unknown[] = []
    for (const child of children) {
      if (isRecord(child) && child.type === "footnoteDefinition") {
        changed = true
        continue
      }
      const next = transform(child, depth)
      if (next !== child) changed = true
      out.push(next)
    }
    return changed ? out : undefined
  }

  const top = transformChildren(value as unknown[], 0)
  return { value: (top ?? value) as Value, numbers, missing }
}

export interface FootnoteCalls {
  /** Footnote number by identifier, in order of first reference (print's numbering). */
  numbers: ReadonlyMap<string, number>
  /** The first reference node of each identifier; later ones repeat its number without a new note. */
  first: ReadonlyMap<string, unknown>
}

const callsCache = new WeakMap<object, FootnoteCalls>()

/**
 * The numbers print gives footnote calls (`prepareFootnotes`), without
 * rewriting the document: for the editor, which shows the same numbers.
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
