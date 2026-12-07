import type { ReferenceNumbering } from "@underleaf/document-core/numbering"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA } from "@underleaf/document-core/references"
import { headingNumber } from "./page-features/numbers"

/**
 * The table of contents as a list, shared by the print renderer and the
 * editor's table of contents so both list the same entries with the same
 * numbers. Rendering (and page numbers) are left to each side.
 */

type Rec = Record<string, unknown>

export interface TocEntry {
  /** Id of the heading (or reference list) the entry points to. */
  id: string
  /** Id of the top-level block that holds it: the editor finds its page from this. */
  blockId: string
  /** Heading level, 1 to 6, before `tocDepths` shifts it. */
  level: number
  /** "2.1" with heading numbering on. */
  number?: string
  title: string
}

/** Default title of a table of contents block without its own. */
export const TOC_DEFAULT_TITLE = "Contents"

/** Blocks whose headings are not part of the document's outline. */
const OUTSIDE_OUTLINE = new Set(["table", "toc", "callout"])

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function plainText(node: unknown): string {
  if (!isRecord(node)) return ""
  if (typeof node.text === "string") return node.text
  return Array.isArray(node.children) ? node.children.map(plainText).join("") : ""
}

/**
 * Headings in document order, plus the reference list when it prints a
 * title of its own. Headings inside tables and callouts are left out: they
 * label that block and are not sections of the document.
 */
export function tocEntries(children: readonly unknown[], numbering: ReferenceNumbering | undefined): TocEntry[] {
  const entries: TocEntry[] = []
  const visit = (node: unknown, blockId: string) => {
    if (!isRecord(node) || typeof node.type !== "string") return
    const type = node.type
    const id = typeof node.id === "string" ? node.id : ""
    const level = /^h([1-6])$/.exec(type)?.[1]
    if (level) {
      const title = plainText(node).trim()
      if (id && title) entries.push({ id, blockId, level: Number(level), number: numbering ? headingNumber(node, numbering) : undefined, title })
      return
    }
    if (type === "bibliography") {
      const index = numbering?.index
      if (id && index && id === index.bibliographyId && index.citedKeys.size > 0 && !index.bibliographyHeaded) {
        const parsed = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(node)
        const title = parsed.success ? parsed.data.title ?? "References" : ""
        if (title) entries.push({ id, blockId, level: 1, title })
      }
      return
    }
    if (OUTSIDE_OUTLINE.has(type) || !Array.isArray(node.children)) return
    for (const child of node.children) visit(child, blockId)
  }
  for (const node of children) {
    if (isRecord(node) && typeof node.id === "string") visit(node, node.id)
  }
  return entries
}

/** The looks of a table of contents block (`style`); the PDF draws each the same way (crates/underleaf-typst `toc`). */
export const TOC_STYLES = [
  { id: "classic", label: "Classic", hint: "Dotted leaders and page numbers" },
  { id: "minimal", label: "Minimal", hint: "Page numbers, no dots" },
  { id: "compact", label: "Compact", hint: "Two levels, tight" },
  { id: "plain", label: "Plain", hint: "Titles only, no page numbers" },
] as const
export type TocStyle = (typeof TOC_STYLES)[number]["id"]

/** The block's style: classic when unset or unknown. */
export function tocStyle(element: Rec): TocStyle {
  return TOC_STYLES.find((style) => style.id === element.style)?.id ?? "classic"
}

/** Deepest heading level listed: the block's own (1 to 6), else 2 for compact and 3. */
export function tocMaxLevel(element: Rec): number {
  const depth = element.depth
  if (typeof depth === "number" && Number.isInteger(depth) && depth >= 1 && depth <= 6) return depth
  return tocStyle(element) === "compact" ? 2 : 3
}

/** Entries at or above `maxLevel`: what the contents lists (the PDF's outline depth). */
export function tocVisible(entries: readonly TocEntry[], maxLevel: number): TocEntry[] {
  return entries.filter((entry) => entry.level <= maxLevel)
}

/** Display depth of each entry, 1-based from the shallowest level present (a document of h2s starts at 1). */
export function tocDepth(entry: TocEntry, entries: readonly TocEntry[]): number {
  const top = entries.reduce((min, candidate) => Math.min(min, candidate.level), 6)
  return entry.level - top + 1
}

/** The block's title: its own, none when it is set to "", else the default. */
export function tocTitle(element: Rec): string {
  return typeof element.title === "string" ? element.title : TOC_DEFAULT_TITLE
}

/** Layout of the table of contents, shared by print (`PAGE_FEATURES_CSS`) and the editor's page view. */
export const TOC_CSS = String.raw`
.ul-toc-title { break-after: avoid; }
.ul-toc-list { list-style: none; margin: 0; padding: 0; }
.ul-toc-entry { margin: 0.3em 0; break-inside: avoid; }
.ul-toc-entry a { display: flex; align-items: baseline; color: inherit; text-decoration: none; }
.ul-toc-level-1 { font-weight: 600; margin-top: 0.6em; }
.ul-toc-leader::after { content: ". . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . ."; }
.ul-toc-style-compact { font-size: 0.92em; }
.ul-toc-style-compact .ul-toc-entry { margin: 0.2em 0; }
.ul-toc-style-compact .ul-toc-level-1 { margin-top: 0.45em; }
.ul-toc-style-minimal .ul-toc-entry { margin: 0.5em 0; }
.ul-toc-style-minimal .ul-toc-level-1 { margin-top: 1.1em; }
.ul-toc-style-minimal .ul-toc-leader, .ul-toc-style-plain .ul-toc-leader { border: 0; }
.ul-toc-style-minimal .ul-toc-leader::after, .ul-toc-style-plain .ul-toc-leader::after { content: none; }
.ul-toc-style-plain .ul-page { display: none; }
.ul-toc-level-2 { padding-left: 1.5em; }
.ul-toc-level-3 { padding-left: 3em; }
.ul-toc-level-4, .ul-toc-level-5, .ul-toc-level-6 { padding-left: 4.5em; }
.ul-toc-number { min-width: 2.2em; margin-right: 0.4em; font-variant-numeric: tabular-nums; }
.ul-toc-text { min-width: 0; }
.ul-toc-leader { flex: 1; min-width: 1em; margin: 0 0.4em; overflow: hidden; white-space: nowrap; opacity: 0.6; }
.ul-page { opacity: 0.7; }
.ul-page { font-variant-numeric: tabular-nums; }
`
