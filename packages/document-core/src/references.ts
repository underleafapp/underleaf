import { z } from "zod"
import modelConstants from "./model-constants.json"

/**
 * Cross-references and citations. Both point at stable identities — a node
 * ID or a bibliography key — so every broken link is detectable statically,
 * without rendering. Integrity problems are reported, never persisted as
 * schema failures: deleting a figure must not make a document unsavable.
 */

export type CitationStyle =
  | "ieee"
  | "apa"
  | "chicago-author-date"
  | "mla"
  | "nature"
  | "vancouver"
  | "harvard-cite-them-right"
  | "association-for-computing-machinery"
  | "american-physics-society"
  | "springer-basic"
export const CITATION_STYLES = modelConstants.citationStyles as unknown as readonly [CitationStyle, ...CitationStyle[]]

export type BibliographyEntryType = "article" | "inproceedings" | "book" | "chapter" | "thesis" | "report" | "web" | "misc"
export const BIBLIOGRAPHY_ENTRY_TYPES = modelConstants.bibliographyEntryTypes as unknown as readonly [BibliographyEntryType, ...BibliographyEntryType[]]

/**
 * Keys are the BibTeX-legal printable ASCII set: no whitespace, comma, braces,
 * quotes, "#", "%", "~" or backslash. Digits may lead and "/" is allowed, so
 * real-world keys such as ACM's 10.1145/3290605.3300233 import unchanged.
 * Every such key resolves end to end (`#cite(label("…"))` → Hayagriva JSON).
 */
export const CITATION_KEY_PATTERN = /^[!$&'()*+\-./0-9:;<=>?@A-Z[\]^_`a-z|]{1,128}$/
export const CITATION_KEY_RULE = "Citation keys are 1-128 printable ASCII characters without spaces or any of , { } \" # % ~ \\"
export const CITATION_KEY_SCHEMA = z.string().regex(CITATION_KEY_PATTERN, CITATION_KEY_RULE)

const SHORT = z.string().trim().min(1).max(300)
const NAME_LIST = z.array(z.string().trim().min(1).max(200)).min(1).max(100)

export const BIBLIOGRAPHY_ENTRY_SCHEMA = z.object({
  key: CITATION_KEY_SCHEMA,
  type: z.enum(BIBLIOGRAPHY_ENTRY_TYPES),
  title: z.string().trim().min(1).max(1000),
  /** "Family, Given" — the form BibTeX and Typst both parse unambiguously. */
  authors: NAME_LIST.optional(),
  editors: NAME_LIST.optional(),
  year: z.number().int().min(1000).max(2200).optional(),
  month: z.number().int().min(1).max(12).optional(),
  /** Journal, proceedings, containing book, or website name. */
  venue: SHORT.optional(),
  volume: z.string().trim().min(1).max(40).optional(),
  issue: z.string().trim().min(1).max(40).optional(),
  pages: z.string().trim().regex(/^[0-9A-Za-z]+(?:\s*[-–]\s*[0-9A-Za-z]+)?$/, "Use a page or range such as 12 or 12-19").optional(),
  publisher: SHORT.optional(),
  /** University for theses, organization for reports. */
  institution: SHORT.optional(),
  edition: z.string().trim().min(1).max(40).optional(),
  doi: z.string().trim().regex(/^10\.\d{4,9}\/\S+$/, "Use a bare DOI such as 10.1145/3290605.3300233").optional(),
  url: z.string().trim().url().max(2000).refine((value) => /^https?:\/\//i.test(value), "Use an http(s) URL").optional(),
  /** ISO date the web resource was accessed. */
  accessed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional(),
  note: z.string().trim().min(1).max(500).optional(),
}).strict()
export type BibliographyEntry = z.infer<typeof BIBLIOGRAPHY_ENTRY_SCHEMA>

export const BIBLIOGRAPHY_NODE_DATA_SCHEMA = z.object({
  entries: z.array(BIBLIOGRAPHY_ENTRY_SCHEMA).max(2000),
  style: z.enum(CITATION_STYLES).optional(),
  /** Section title above the list; defaults to "References". */
  title: z.string().trim().max(80).optional(),
}).passthrough().superRefine((data, context) => {
  const seen = new Set<string>()
  data.entries.forEach((entry, index) => {
    if (seen.has(entry.key)) context.addIssue({ code: "custom", path: ["entries", index, "key"], message: `Duplicate citation key ${entry.key}` })
    seen.add(entry.key)
  })
})

export const CITE_NODE_DATA_SCHEMA = z.object({
  keys: z.array(CITATION_KEY_SCHEMA).min(1).max(20),
  /** Pinpoint such as "p. 4" or "ch. 2", attached to the last key. */
  locator: z.string().trim().min(1).max(80).optional(),
  /** "prose" renders the author in running text, e.g. "Smith et al. [3]". */
  form: z.enum(["normal", "prose"]).optional(),
}).passthrough()

export const REF_NODE_DATA_SCHEMA = z.object({
  /** Stable ID of the heading, equation, figure or table being referenced. */
  target: z.string().min(1).max(256),
  /**
   * "number" drops the supplement: "3" instead of "Figure 3". "page" prints
   * the page the target starts on ("see page @fig{.page}" → "see page 4").
   */
  form: z.enum(["full", "number", "page"]).optional(),
}).passthrough()

/** What each referenceable node type renders as when cited by a ref. */
export const REFERENCE_TARGET_KINDS: Readonly<Record<string, "heading" | "equation" | "figure" | "table" | "theorem">> = Object.freeze({
  h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading",
  equation: "equation",
  img: "figure", mermaid: "figure", drawing: "figure", barchart: "figure", plot: "figure", terminal: "figure",
  table: "table",
  // A proof is a `theorem` node too, but it is unnumbered: see `referenceTypeOf`.
  theorem: "theorem",
})
export type ReferenceTargetKind = (typeof REFERENCE_TARGET_KINDS)[string]

export interface ReferenceIndex {
  /** Every element ID in the document with its type. */
  types: ReadonlyMap<string, string>
  /** IDs of referenceable nodes that at least one valid ref points at. */
  referenced: ReadonlySet<string>
  /** Keys defined by the (first) bibliography block. */
  citationKeys: ReadonlySet<string>
  /** Keys actually cited somewhere in valid citations. */
  citedKeys: ReadonlySet<string>
  /** ID of the bibliography block that renders; extras are ignored. */
  bibliographyId?: string
  /**
   * True when a "References" (or "Bibliography") heading sits right before that block, as agents
   * and LaTeX habits write it: the block then prints no title of its own, so it is not printed twice.
   */
  bibliographyHeaded?: boolean
}

interface Visit {
  node: Record<string, unknown>
  topId?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function plainText(node: unknown): string {
  if (!isRecord(node)) return ""
  if (typeof node.text === "string") return node.text
  return Array.isArray(node.children) ? node.children.map(plainText).join("") : ""
}

/**
 * The type a ref sees for a node. A proof is unnumbered, so it reads as
 * "proof", which is not a reference target.
 */
export function referenceTypeOf(node: Record<string, unknown>): string | undefined {
  if (typeof node.type !== "string") return undefined
  return node.type === "theorem" && node.kind === "proof" ? "proof" : node.type
}

function walk(content: unknown): Visit[] {
  const visits: Visit[] = []
  if (!Array.isArray(content)) return visits
  const pending: Visit[] = []
  for (let index = content.length - 1; index >= 0; index -= 1) {
    const node = content[index]
    if (isRecord(node)) pending.push({ node, topId: typeof node.id === "string" ? node.id : undefined })
  }
  while (pending.length > 0) {
    const current = pending.pop()!
    visits.push(current)
    const children = current.node.children
    if (!Array.isArray(children)) continue
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index]
      if (isRecord(child) && typeof child.type === "string") pending.push({ node: child, topId: current.topId })
    }
  }
  return visits
}

/** Resolve every ref and citation once, for renderers. */
export function buildReferenceIndex(content: unknown): ReferenceIndex {
  const visits = walk(content)
  const types = new Map<string, string>()
  for (const { node } of visits) {
    if (typeof node.id === "string" && typeof node.type === "string") types.set(node.id, referenceTypeOf(node) ?? node.type)
  }

  // Only the first bibliography block renders.
  const primary = visits.find((visit) => visit.node.type === "bibliography")
  const parsedBibliography = primary ? BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(primary.node) : undefined
  const citationKeys = new Set(parsedBibliography?.success ? parsedBibliography.data.entries.map((entry) => entry.key) : [])

  const referenced = new Set<string>()
  const citedKeys = new Set<string>()
  for (const { node } of visits) {
    if (node.type === "ref" && typeof node.target === "string") {
      const targetType = types.get(node.target)
      if (targetType && REFERENCE_TARGET_KINDS[targetType]) referenced.add(node.target)
    }
    if (node.type === "cite" && Array.isArray(node.keys)) {
      for (const key of node.keys) if (typeof key === "string" && citationKeys.has(key)) citedKeys.add(key)
    }
  }
  const position = Array.isArray(content) && primary ? content.indexOf(primary.node) : -1
  const before = position > 0 ? (content as unknown[])[position - 1] : undefined
  const headed = isRecord(before) && typeof before.type === "string" && REFERENCE_TARGET_KINDS[before.type] === "heading"
    && /^\s*(?:\d+(?:\.\d+)*\.?\s+)?(?:references|bibliography|works cited|literature)\s*$/i.test(plainText(before))
  return { types, referenced, citationKeys, citedKeys, ...(typeof primary?.node.id === "string" ? { bibliographyId: primary.node.id } : {}), ...(headed ? { bibliographyHeaded: true } : {}) }
}
