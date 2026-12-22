import {
  BIBLIOGRAPHY_NODE_DATA_SCHEMA,
  CITE_NODE_DATA_SCHEMA,
  REFERENCE_TARGET_KINDS,
  buildReferenceIndex,
  type BibliographyEntry,
  type CitationStyle,
  type ReferenceIndex,
  type ReferenceTargetKind,
} from "./references"
import { THEOREM_COUNTERS, THEOREM_NAMES, theoremKindOf, type TheoremCounter } from "./theorem"
import { formatAuthorDateCitation, formatNumericCitation, formatProseCitation, isNumericCitationStyle } from "./citation-format"

/**
 * Display labels for every referenceable node and citation, computed by the
 * rules the print renderer applies (packages/document-export/src/print), so
 * the editor shows the numbers the PDF will.
 *
 * Rules mirrored from the renderer:
 * - Images, diagrams and drawings are figures (one shared counter) when they
 *   have a caption or are referenced; tables are figures with their own
 *   counter under the same rule.
 * - Display equations are numbered (1), (2), … unless `equationNumbering` is
 *   false, in which case only referenced ones are. `\tag{X}` shows X and,
 *   with numbering on, does not advance the counter. Equations that fall
 *   back to raw LaTeX have no number.
 * - Headings follow Typst's `numbering` patterns, including zero padding for
 *   levels skipped inside a section (`2.0.1`). Leading levels that have no
 *   heading yet are dropped, so an h2 with no h1 above it is `1`, not `0.1`
 *   (the renderer's `underleaf-heading-numbering`). Without heading
 *   numbering a ref names the heading: Section “Title”.
 * - Theorem-like blocks follow amsthm: theorem, lemma, proposition and
 *   corollary share one counter; definition, remark and example have their
 *   own; proofs are unnumbered and cannot be referenced.
 * - Numeric citation styles number sources by order of first citation (ACM
 *   numbers its alphabetical reference list instead).
 */

export interface NumberingOptions {
  headingNumbering?: string
  equationNumbering?: boolean
  /**
   * Whether display or inline LaTeX typesets (KaTeX). The converter
   * lives in the export package, so callers pass it in; omitted means every
   * equation converts.
   */
  isEquationConvertible?: (tex: string, display: boolean) => boolean
}

export interface ReferenceTarget {
  id: string
  /** Node type, e.g. `h2` or `img`. */
  type: string
  kind: ReferenceTargetKind
  /** `Figure 2`, `Equation (3)`, `Section 2.1` or `Section “Methods”`; undefined when the node cannot be referenced (an equation that falls back). */
  label?: string
  /** The number alone, as the `number` ref form renders it. */
  numberLabel?: string
  /** Caption, heading title or LaTeX, for pickers. */
  detail: string
  /** True when the number only appears once something references the node (an uncaptioned figure). */
  provisional: boolean
}

export interface ReferenceNumbering {
  /** Referenceable nodes in document order. */
  targets: readonly ReferenceTarget[]
  byId: ReadonlyMap<string, ReferenceTarget>
  index: ReferenceIndex
  citationStyle: CitationStyle
  /** Bibliography entries by key (empty without a valid bibliography). */
  entries: ReadonlyMap<string, BibliographyEntry>
  /** Cited keys in citation-number order. */
  citationOrder: readonly string[]
  /** Number each heading node shows in the PDF, keyed by the node object; empty without heading numbering. */
  headingNumbers: ReadonlyMap<object, string>
  /** Text of a `ref` node as the PDF shows it (`??` when broken). */
  refLabel(node: Record<string, unknown>): string
  /** Text of a `cite` node as the PDF shows it (`[?]` when broken). */
  citeLabel(node: Record<string, unknown>): string
}

type Rec = Record<string, unknown>

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function plainText(node: unknown): string {
  if (typeof node === "string") return node
  if (Array.isArray(node)) return node.map(plainText).join("")
  if (!isRecord(node)) return ""
  if (typeof node.text === "string") return node.text
  return Array.isArray(node.children) ? node.children.map(plainText).join("") : ""
}

/** Whether a caption renders to anything (text, or an inline node such as math). */
function hasCaption(value: unknown): boolean {
  if (typeof value === "string") return value.trim() !== ""
  if (Array.isArray(value)) return value.some((item) => isRecord(item) && (typeof item.text === "string" ? item.text.trim() !== "" : hasCaption(item.children) || typeof item.type === "string"))
  if (isRecord(value)) return hasCaption(value.children)
  return false
}

const ROMAN: ReadonlyArray<readonly [number, string]> = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]]

function formatCounter(kind: "1" | "I" | "a", value: number): string {
  if (kind === "1") return String(value)
  if (kind === "I") {
    if (value === 0) return "N"
    let rest = value
    let out = ""
    for (const [size, glyph] of ROMAN) while (rest >= size) { out += glyph; rest -= size }
    return out
  }
  if (value === 0) return "-"
  return String.fromCharCode(97 + ((value - 1) % 26)).repeat(Math.floor((value - 1) / 26) + 1)
}

/**
 * Typst `numbering(pattern, ..counters)` for the heading patterns Underleaf
 * allows: numbers beyond the pattern's symbols repeat the last symbol with the
 * last separator (`1.1` → `2.0.1`; `1` → `201`). Leading zero counters (levels
 * above the first heading) are dropped first, as the renderer does: an h2
 * before any h1 is `1`, an h3 under it `1.1`.
 */
export function formatHeadingNumber(pattern: string, rawCounters: readonly number[]): string {
  let first = 0
  while (first < rawCounters.length - 1 && rawCounters[first] === 0) first += 1
  const counters = rawCounters.slice(first)
  const symbols = pattern.split(".").map((symbol) => (symbol === "I" || symbol === "a" ? symbol : "1") as "1" | "I" | "a")
  const separator = symbols.length > 1 ? "." : ""
  return counters.map((value, position) => `${position === 0 ? "" : separator}${formatCounter(symbols[Math.min(position, symbols.length - 1)], value)}`).join("")
}

const HEADING_PATTERNS = new Set(["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"])

interface Counters { image: number; table: number; equation: number; theorem: Record<TheoremCounter, number> }

function imageRenders(node: Rec): boolean {
  const url = typeof node.url === "string" ? node.url : typeof node.imageUrl === "string" ? node.imageUrl : ""
  return url.trim() !== "" && !/^\s*(?:javascript|vbscript):/i.test(url)
}

function tableRenders(node: Rec): boolean {
  return Array.isArray(node.children) && node.children.some((row) => isRecord(row) && (row.type === "tr" || row.type === "table_row") && Array.isArray(row.children) && row.children.some(isRecord))
}

function splitTag(source: string): { tag?: string; bare?: boolean } {
  const match = /\\tag(\*)?\s*\{/.exec(source)
  if (!match) return {}
  const start = match.index + match[0].length
  let depth = 1
  let end = start
  for (; end < source.length && depth; end += 1) {
    if (source[end] === "\\") { end += 1; continue }
    if (source[end] === "{") depth += 1
    if (source[end] === "}") depth -= 1
  }
  return depth ? {} : { tag: source.slice(start, end - 1), bare: Boolean(match[1]) }
}

/** Adds every heading under `table` to `into`, and every table and callout, whose headings are then in it too (iteratively: nesting is untrusted). */
function markTableHeadings(table: Rec, into: WeakSet<object>): void {
  const stack: unknown[] = Array.isArray(table.children) ? [...table.children] : []
  while (stack.length > 0) {
    const node = stack.pop()
    if (!isRecord(node)) continue
    if (typeof node.type === "string" && /^(?:h[1-6]|table|callout)$/.test(node.type)) into.add(node)
    if (Array.isArray(node.children)) for (const child of node.children) stack.push(child)
  }
}

export function computeReferenceNumbering(content: unknown, options: NumberingOptions = {}): ReferenceNumbering {
  const index = buildReferenceIndex(content)
  const headingPattern = options.headingNumbering && HEADING_PATTERNS.has(options.headingNumbering) ? options.headingNumbering : undefined
  const equationsNumbered = options.equationNumbering !== false
  const targets: ReferenceTarget[] = []
  const byId = new Map<string, ReferenceTarget>()
  const counters: Counters = { image: 0, table: 0, equation: 0, theorem: { theorem: 0, definition: 0, remark: 0, example: 0 } }
  const headingCounter: number[] = []
  const headingNumbers = new Map<object, string>()
  const citationOrder: string[] = []
  const citationNumber = new Map<string, number>()
  let bibliography: Rec | undefined

  const add = (target: ReferenceTarget) => {
    targets.push(target)
    byId.set(target.id, target)
  }

  // Headings inside tables and callouts, found when the outermost one is reached: walking the ones inside again would take quadratic time.
  const inTable = new WeakSet<object>()
  // Depth-first, document order, with an explicit stack: nesting is untrusted.
  const stack: unknown[] = []
  const pushChildren = (node: Rec) => {
    const caption = node.caption
    const captionNodes = Array.isArray(caption) ? caption : isRecord(caption) && Array.isArray(caption.children) ? caption.children : []
    // Table captions render above the table, figure captions below.
    const ordered: unknown[] = node.type === "table" ? [...captionNodes, ...(Array.isArray(node.children) ? node.children : [])] : [...(Array.isArray(node.children) ? node.children : []), ...captionNodes]
    for (let at = ordered.length - 1; at >= 0; at -= 1) stack.push(ordered[at])
  }
  if (Array.isArray(content)) for (let at = content.length - 1; at >= 0; at -= 1) stack.push(content[at])

  while (stack.length > 0) {
    const node = stack.pop()
    if (!isRecord(node) || typeof node.type !== "string") continue
    const type = node.type
    const id = typeof node.id === "string" ? node.id : undefined
    const kind = REFERENCE_TARGET_KINDS[type]
    const referenced = id !== undefined && index.referenced.has(id)

    // Headings in a table cell or a callout label that block: they are not sections.
    if ((type === "table" || type === "callout") && !inTable.has(node)) markTableHeadings(node, inTable)

    if (kind === "heading" && inTable.has(node)) {
      // A heading in a table cell or callout is not a section: no number, no step in the count.
      if (id) {
        const title = plainText(node).trim()
        add({ id, type, kind, detail: title, provisional: false, label: `Section “${title || "section"}”`, numberLabel: title || "section" })
      }
    } else if (kind === "heading") {
      const level = Number(type.slice(1))
      headingCounter.length = Math.min(headingCounter.length, level)
      while (headingCounter.length < level - 1) headingCounter.push(0)
      headingCounter[level - 1] = (headingCounter[level - 1] ?? 0) + 1
      // The PDF numbers only as many levels as the pattern has parts ("1" numbers h1 alone, "1.1" h1 and h2); deeper headings still count.
      const number = headingPattern && level <= headingPattern.split(".").length ? formatHeadingNumber(headingPattern, headingCounter) : undefined
      if (number !== undefined) headingNumbers.set(node, number)
      if (id) {
        const title = plainText(node).trim()
        add({
          id, type, kind, detail: title, provisional: false,
          label: number !== undefined ? `Section ${number}` : `Section “${title || "section"}”`,
          numberLabel: number ?? (title || "section"),
        })
      }
    } else if (kind === "figure") {
      const renders = type === "img" ? imageRenders(node) : true
      if (renders && id) {
        const numbered = hasCaption(node.caption) || referenced
        if (numbered) counters.image += 1
        const number = numbered ? counters.image : counters.image + 1
        add({ id, type, kind, detail: plainText(node.caption).trim(), provisional: !numbered, label: `Figure ${number}`, numberLabel: String(number) })
      } else if (renders && (hasCaption(node.caption) || referenced)) {
        counters.image += 1
      }
    } else if (kind === "table") {
      if (tableRenders(node)) {
        const numbered = hasCaption(node.caption) || referenced
        if (numbered) counters.table += 1
        const number = numbered ? counters.table : counters.table + 1
        if (id) add({ id, type, kind, detail: plainText(node.caption).trim(), provisional: !numbered, label: `Table ${number}`, numberLabel: String(number) })
      }
    } else if (kind === "equation") {
      const tex = typeof node.texExpression === "string" ? node.texExpression : ""
      const { tag, bare } = splitTag(tex)
      const renders = tex.trim() !== "" && (options.isEquationConvertible?.(tex, true) ?? true)
      if (renders) {
        let value: string | undefined
        let provisional = false
        if (tag !== undefined) {
          value = bare ? tag : `(${tag})`
          // \tag replaces the number; with numbering on it also gives the step back.
          if (!equationsNumbered) counters.equation += 1
        } else if (equationsNumbered || referenced) {
          counters.equation += 1
          value = `(${counters.equation})`
        } else {
          value = `(${counters.equation + 1})`
          provisional = true
        }
        if (id) add({ id, type, kind, detail: tex.replace(/\s+/g, " ").trim().slice(0, 80), provisional, label: `Equation ${value}`, numberLabel: value })
      } else if (id) {
        add({ id, type, kind, detail: tex.replace(/\s+/g, " ").trim().slice(0, 80), provisional: false })
      }
    } else if (kind === "theorem") {
      // amsthm: theorem, lemma, proposition and corollary share a counter; proofs are unnumbered.
      const theoremKind = theoremKindOf(node)
      if (theoremKind !== "proof") {
        const counter = THEOREM_COUNTERS[theoremKind]
        counters.theorem[counter] += 1
        const number = counters.theorem[counter]
        const title = typeof node.title === "string" ? node.title.trim() : ""
        if (id) add({ id, type, kind, detail: title, provisional: false, label: `${THEOREM_NAMES[theoremKind]} ${number}`, numberLabel: String(number) })
      }
    } else if (type === "bibliography" && !bibliography) {
      bibliography = node
    } else if (type === "cite" && index.bibliographyId !== undefined) {
      const parsed = CITE_NODE_DATA_SCHEMA.safeParse(node)
      // A group with an unknown key still numbers (and lists) the keys it does know.
      if (parsed.success) {
        for (const key of parsed.data.keys) {
          if (index.citationKeys.has(key) && !citationNumber.has(key)) {
            citationOrder.push(key)
            citationNumber.set(key, citationOrder.length)
          }
        }
      }
    }
    pushChildren(node)
  }

  const parsedBibliography = bibliography ? BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(bibliography) : undefined
  const entries = new Map<string, BibliographyEntry>(parsedBibliography?.success ? parsedBibliography.data.entries.map((entry) => [entry.key, entry]) : [])
  const citationStyle: CitationStyle = parsedBibliography?.success ? parsedBibliography.data.style ?? "ieee" : "ieee"
  const numeric = isNumericCitationStyle(citationStyle)
  if (citationStyle === "association-for-computing-machinery") {
    // ACM numbers its alphabetically sorted reference list, not citation order.
    const sortKey = (key: string) => {
      const entry = entries.get(key)!
      return `${(entry.authors ?? entry.editors ?? [entry.title]).map((name) => name.toLowerCase()).join(";")}\u0000${entry.year ?? ""}\u0000${entry.title.toLowerCase()}`
    }
    citationOrder.sort((a, b) => sortKey(a) < sortKey(b) ? -1 : sortKey(a) > sortKey(b) ? 1 : 0)
    citationOrder.forEach((key, position) => citationNumber.set(key, position + 1))
  }

  return {
    targets, byId, index, citationStyle, entries, citationOrder, headingNumbers,
    refLabel(node) {
      // Hot path in the editor (one call per chip per change): no schema parsing.
      const target = typeof node.target === "string" ? node.target : ""
      if (!target || target.length > 256 || !index.referenced.has(target)) return "??"
      const resolved = byId.get(target)
      // A target that lost its label (an equation that falls back) renders ??.
      // The page is only known after layout; the print engine fills it in.
      if (node.form === "page") return resolved ? "#" : "??"
      return (node.form === "number" ? resolved?.numberLabel : resolved?.label) ?? "??"
    },
    citeLabel(node) {
      const keys = Array.isArray(node.keys) && node.keys.length > 0 && node.keys.length <= 20 ? node.keys : undefined
      const locator = typeof node.locator === "string" && node.locator.trim() ? node.locator.trim().slice(0, 80) : undefined
      if (!keys || index.bibliographyId === undefined) return "[?]"
      // Each key the bibliography knows prints; a group with an unknown key marks it with [?] instead of losing the rest.
      const known = keys.filter((key): key is string => typeof key === "string" && entries.has(key))
      if (known.length === 0) return "[?]"
      const missing = known.length < keys.length ? " [?]" : ""
      const lastKey = known[known.length - 1]
      const parts = known.map((key) => ({ entry: entries.get(key)!, number: citationNumber.get(key), ...(locator && key === lastKey ? { locator } : {}) }))
      if (node.form === "prose") return formatProseCitation(citationStyle, numeric ? parts : parts.map((part) => ({ entry: part.entry, ...(part.locator ? { locator: part.locator } : {}) }))) + missing
      return (numeric
        ? formatNumericCitation(citationStyle, parts.map((part) => ({ number: part.number ?? 0, ...(part.locator ? { locator: part.locator } : {}) })))
        : formatAuthorDateCitation(citationStyle, parts.map((part) => ({ entry: part.entry, ...(part.locator ? { locator: part.locator } : {}) })))) + missing
    },
  }
}
