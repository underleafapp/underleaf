/** Shared document-outline extraction and browser navigation primitives. */

import { THEOREM_NAMES, theoremKindOf } from "@underleaf/document-core/theorem"
import { mediaCaptionText } from "@underleaf/document-export/media-caption"
import {
  documentNodeText,
  firstNodeString,
  isNodeRecord,
  nodeChildren,
  nodeId,
  nodeType,
  type DocumentNodeRecord,
} from "@/editor/document/node-utils"
import { HEADING_LEVELS } from "./outline-move"

function truncateLabel(value: string, length: number): string {
  return value.length > length ? `${value.slice(0, length)}…` : value
}

function prefixedLabel(prefix: string, value: string | undefined, fallback: string, length?: number): string {
  if (!value) return fallback
  return `${prefix}: ${length ? truncateLabel(value, length) : value}`
}

/** A block's caption, kept as text or as the text nodes images and tables use. */
function captionOf(record: DocumentNodeRecord): string | undefined {
  return mediaCaptionText(record.caption).trim() || undefined
}

const OBJECT_LABEL_LENGTH = 32

/** What sets a table apart when it has no caption: the words of its first row. */
function firstRowWords(record: DocumentNodeRecord): string | undefined {
  const row = nodeChildren(record)[0]
  const cells = row ? nodeChildren(row).map((cell) => documentNodeText(cell).trim()).filter(Boolean) : []
  return cells.length > 0 ? truncateLabel(cells.join(", "), OBJECT_LABEL_LENGTH) : undefined
}

/** A code block's first line that says something: not blank, a brace, or a comment's opening. */
function firstCodeLine(record: DocumentNodeRecord): string | undefined {
  const lines = nodeChildren(record).flatMap((line) => documentNodeText(line).split("\n"))
  const line = lines.map((text) => text.trim()).find((text) => /[\p{L}\p{N}]/u.test(text))
  return line ? truncateLabel(line, OBJECT_LABEL_LENGTH) : undefined
}

/** A chart's series, when they were given names. */
function seriesNames(record: DocumentNodeRecord): string | undefined {
  const names = Array.isArray(record.datasets)
    ? record.datasets.map((series) => isNodeRecord(series) && typeof series.label === "string" ? series.label.trim() : "").filter((name) => name && !/^Series(?: \d+)?$/.test(name))
    : []
  return names.length > 0 ? truncateLabel(names.join(", "), OBJECT_LABEL_LENGTH) : undefined
}

/** The label of a heading or of one of OUTLINE_OBJECT_TYPES; null leaves the block out. */
function outlineTitle(record: DocumentNodeRecord): string | null {
  const type = nodeType(record, "p")
  const text = documentNodeText(record).trim()
  // An empty heading (just inserted, nothing typed yet) is not listed, as print's contents leave it out.
  if (Object.hasOwn(HEADING_LEVELS, type)) return text || null

  switch (type) {
    case "toc":
      return "Contents"
    case "code_block":
    case "code": {
      const language = firstNodeString(record, ["lang", "language"])
      return prefixedLabel("Code", captionOf(record) ?? firstCodeLine(record), language ? `Code (${language})` : "Code block")
    }
    case "table":
      return prefixedLabel("Table", captionOf(record) ?? firstRowWords(record), "Table")
    case "theorem": {
      const kind = THEOREM_NAMES[theoremKindOf(record)]
      const title = firstNodeString(record, ["title"])
      // Its paragraphs are joined with a space, not run together.
      const words = nodeChildren(record).map((child) => documentNodeText(child).trim()).filter(Boolean).join(" ")
      return prefixedLabel(kind, title || (kind === "Proof" ? undefined : words), kind, 24)
    }
    case "math":
    case "equation":
      // TeX source reads as noise in a list of labels.
      return "Equation"
    case "mermaid":
      return prefixedLabel("Diagram", captionOf(record), "Diagram")
    case "chart":
    case "barchart":
      return prefixedLabel("Chart", captionOf(record) ?? firstNodeString(record, ["title"]) ?? seriesNames(record), "Chart")
    case "terminal":
      return prefixedLabel("Terminal", captionOf(record) ?? firstNodeString(record, ["title"]), "Terminal")
    case "plot":
      return prefixedLabel("Graph", captionOf(record) ?? firstNodeString(record, ["title"]), "Graph")
    case "bibliography":
      return firstNodeString(record, ["title"]) || "References"
    case "drawing":
      return prefixedLabel("Drawing", captionOf(record), "Drawing")
    case "img":
    case "image":
      return prefixedLabel("Image", captionOf(record) ?? firstNodeString(record, ["name", "alt"]), "Image")
    default:
      return null
  }
}

export function getOutlineNodeId(node: unknown, index: number): string {
  return nodeId(node) ?? `block-${index}`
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

const OUTLINE_OBJECT_TYPES = new Set(["table", "code_block", "code", "equation", "math", "mermaid", "chart", "barchart", "plot", "terminal", "drawing", "img", "image", "theorem", "bibliography", "toc"])

/**
 * The document's structure for the outline beside the page: its headings,
 * with the tables, figures, equations and other objects under each. Running
 * text is left out; it is what the outline is a map of. `labelOf` gives a
 * block's number as the page prints it ("Table 2"), which then leads its entry.
 */
export function extractStructuredOutline(nodes: unknown, labelOf?: (id: string) => string | undefined): StructuredOutlineItem[] {
  if (!Array.isArray(nodes)) return []
  const items: StructuredOutlineItem[] = []
  let headingLevel = -1
  nodes.forEach((node, index) => {
    if (!isNodeRecord(node)) return
    const type = nodeType(node, "p")
    const isHeading = Object.hasOwn(HEADING_LEVELS, type)
    if (!isHeading && !OUTLINE_OBJECT_TYPES.has(type)) return
    const title = outlineTitle(node)
    if (!title) return
    if (isHeading) headingLevel = HEADING_LEVELS[type]!
    const id = getOutlineNodeId(node, index)
    const number = isHeading ? undefined : labelOf?.(id)
    items.push({
      title: number ? numbered(number, title) : title,
      url: `#${id}`,
      level: isHeading ? headingLevel : headingLevel + 1,
      kind: isHeading ? "heading" : "object",
      ...(PREVIEW_TYPES.has(type) ? { preview: true as const } : {}),
    })
  })
  return items
}

/** "Table 2" and "Table: Results" as one entry, "Table 2: Results". */
function numbered(number: string, title: string): string {
  const colon = title.indexOf(": ")
  return colon < 0 ? number : `${number}${title.slice(colon)}`
}

export function normalizedOutlineId(url: string): string {
  return url.replace(/^#/, "")
}

export function findOutlineTarget(url: string): HTMLElement | null {
  if (typeof document === "undefined") return null
  const rawId = normalizedOutlineId(url)
  return document.getElementById(rawId)
    || document.getElementById(`block-${rawId}`)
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
