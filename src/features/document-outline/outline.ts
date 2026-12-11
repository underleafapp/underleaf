/** Shared document-outline extraction and browser navigation primitives. */

import { THEOREM_NAMES, theoremKindOf } from "@underleaf/document-core/theorem"
import { entryTitle } from "@underleaf/document-core/entry"
import {
  documentNodeText,
  firstNodeString,
  isNodeRecord,
  nodeId,
  nodeType,
  type DocumentNodeRecord,
} from "@/editor/document/node-utils"

export interface OutlineItem {
  title: string
  url: string
  depth: number
}

export function getOutlineNodeText(node: unknown): string {
  return documentNodeText(node)
}

const HEADING_DEPTHS = {
  h1: 2,
  h2: 2,
  h3: 3,
  h4: 4,
  h5: 4,
  h6: 4,
  heading: 2,
} as const

const FIXED_OUTLINE_ITEMS: Readonly<Record<string, readonly [title: string, depth: number]>> = {
  toc: ["Table of Contents", 2],
  academic: ["Authors", 2],
  author_list: ["Authors", 2],
  column_group: ["Side by side", 2],
  column: ["Side by side", 2],
  hr: ["Divider", 2],
}

interface OutlinePresentation {
  title: string
  depth: number
}

function truncateLabel(value: string, length: number): string {
  return value.length > length ? `${value.slice(0, length)}…` : value
}

function prefixedLabel(prefix: string, value: string | undefined, fallback: string, length?: number): string {
  if (!value) return fallback
  return `${prefix}: ${length ? truncateLabel(value, length) : value}`
}

function outlinePresentation(record: DocumentNodeRecord): OutlinePresentation | null {
  const type = nodeType(record, "p")
  const text = documentNodeText(record).trim()
  const headingDepth = Object.hasOwn(HEADING_DEPTHS, type)
    ? HEADING_DEPTHS[type as keyof typeof HEADING_DEPTHS]
    : undefined
  // An empty heading (just inserted, nothing typed yet) is not listed, as print's contents leave it out.
  if (headingDepth) return text ? { title: text, depth: headingDepth } : null

  const fixed = Object.hasOwn(FIXED_OUTLINE_ITEMS, type) ? FIXED_OUTLINE_ITEMS[type] : undefined
  if (fixed) return { title: fixed[0], depth: fixed[1] }

  switch (type) {
    case "code_block":
    case "code": {
      const language = firstNodeString(record, ["lang", "language"])
      return { title: language ? `Code (${language})` : "Code block", depth: 3 }
    }
    case "table":
      return { title: prefixedLabel("Table", firstNodeString(record, ["caption"]), "Table"), depth: 3 }
    case "callout":
      return { title: prefixedLabel("Callout", text, "Callout", 24), depth: 3 }
    case "theorem": {
      const kind = THEOREM_NAMES[theoremKindOf(record)]
      const title = firstNodeString(record, ["title"])
      return { title: title ? `${kind}: ${truncateLabel(title, 24)}` : kind, depth: 3 }
    }
    case "entry":
      return { title: truncateLabel(entryTitle(record), 40), depth: 3 }
    case "math":
    case "equation":
      // TeX source reads as noise in a list of labels.
      return { title: "Equation", depth: 3 }
    case "mermaid":
      return { title: prefixedLabel("Diagram", firstNodeString(record, ["caption"]), "Diagram"), depth: 3 }
    case "chart":
    case "barchart":
      return { title: prefixedLabel("Chart", firstNodeString(record, ["title", "caption"]), "Chart"), depth: 3 }
    case "terminal":
      return { title: prefixedLabel("Terminal", firstNodeString(record, ["title", "caption"]), "Terminal"), depth: 3 }
    case "plot":
      return { title: prefixedLabel("Graph", firstNodeString(record, ["title", "caption"]), "Graph"), depth: 3 }
    case "bibliography":
      return { title: firstNodeString(record, ["title"]) || "References", depth: 2 }
    case "drawing":
      return { title: prefixedLabel("Drawing", firstNodeString(record, ["caption"]), "Drawing"), depth: 3 }
    case "blockquote":
      return { title: prefixedLabel("Quote", text, "Quote", 24), depth: 3 }
    case "img":
    case "image":
    case "media_embed":
      return { title: prefixedLabel("Image", firstNodeString(record, ["caption", "name", "alt"]), "Image"), depth: 3 }
    default:
      return text ? { title: truncateLabel(text, 28), depth: 2 } : null
  }
}

export function getOutlineNodeId(node: unknown, index: number): string {
  return nodeId(node) ?? `block-${index}`
}

/** Return only semantic heading ids for intersection-based active navigation. */
export function extractHeadingIds(nodes: unknown): string[] {
  if (!Array.isArray(nodes)) return []

  const ids: string[] = []
  for (const [index, node] of nodes.entries()) {
    if (!Object.hasOwn(HEADING_DEPTHS, nodeType(node))) continue
    ids.push(getOutlineNodeId(node, index))
  }
  return ids
}

/** Convert Plate top-level blocks into stable, human-readable navigation items. */
export function extractDocumentOutline(nodes: unknown): OutlineItem[] {
  if (!Array.isArray(nodes)) return []
  const items: OutlineItem[] = []

  nodes.forEach((node, index) => {
    if (!isNodeRecord(node)) return
    const id = getOutlineNodeId(node, index)
    const presentation = outlinePresentation(node)
    if (presentation) items.push({ ...presentation, url: `#${id}` })
  })

  if (items.length === 0 && nodes.length > 0) {
    const firstId = getOutlineNodeId(nodes[0], 0)
    items.push({ title: "Document start", url: `#${firstId}`, depth: 2 })
  }

  return items
}

export interface StructuredOutlineItem {
  title: string
  url: string
  /** Headings nest by level (0 for h1); an object sits one step inside the heading above it. */
  level: number
  kind: "heading" | "object"
  /** Set for blocks that are drawn (image, diagram, chart, graph, drawing, equation): hovering shows them. */
  preview?: true
}

const PREVIEW_TYPES = new Set(["img", "image", "mermaid", "chart", "barchart", "plot", "terminal", "drawing", "equation", "math"])

const HEADING_LEVELS: Readonly<Record<string, number>> = { h1: 0, h2: 1, h3: 2, h4: 3, h5: 3, h6: 3, heading: 0 }
const OUTLINE_OBJECT_TYPES = new Set(["table", "code_block", "code", "equation", "math", "mermaid", "chart", "barchart", "plot", "terminal", "drawing", "img", "image", "theorem", "bibliography", "toc"])

/**
 * The document's structure for the outline beside the page: its headings,
 * with the tables, figures, equations and other objects under each. Running
 * text is left out; it is what the outline is a map of.
 */
export function extractStructuredOutline(nodes: unknown): StructuredOutlineItem[] {
  if (!Array.isArray(nodes)) return []
  const items: StructuredOutlineItem[] = []
  let headingLevel = -1
  nodes.forEach((node, index) => {
    if (!isNodeRecord(node)) return
    const type = nodeType(node, "p")
    const isHeading = Object.hasOwn(HEADING_LEVELS, type)
    if (!isHeading && !OUTLINE_OBJECT_TYPES.has(type)) return
    const presentation = outlinePresentation(node)
    if (!presentation) return
    if (isHeading) headingLevel = HEADING_LEVELS[type]!
    items.push({
      title: presentation.title,
      url: `#${getOutlineNodeId(node, index)}`,
      level: isHeading ? headingLevel : headingLevel + 1,
      kind: isHeading ? "heading" : "object",
      ...(PREVIEW_TYPES.has(type) ? { preview: true as const } : {}),
    })
  })
  return items
}

export function normalizedOutlineId(url: string): string {
  return url.replace(/^#/, "")
}

export function findOutlineTarget(url: string): HTMLElement | null {
  if (typeof document === "undefined") return null
  const rawId = normalizedOutlineId(url)
  return document.getElementById(rawId)
    || document.getElementById(`block-${rawId}`)
    || document.getElementById(`heading-${rawId}`)
    || (document.querySelector(`[data-block-id="${rawId}"]`) as HTMLElement | null)
}

export function scrollToOutlineTarget(url: string): HTMLElement | null {
  const target = findOutlineTarget(url)
  if (!target) return null
  const reduceMotion = typeof window !== "undefined"
    && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  // Land below the fade under the header rather than half hidden by it.
  target.style.scrollMarginTop = "48px"
  target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" })
  return target
}
