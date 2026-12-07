import type { BlockKind } from "./pagination"

const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"])

/** Print keeps a table of at most this many rows on one page (`ul-table-keep`, print-elements.tsx). */
const TABLE_KEEP_ROWS = 12

interface BlockNode {
  type?: unknown
  children?: unknown
}

/** How a block meets a page boundary, following the print stylesheet. */
export function blockKind(node: BlockNode | undefined): BlockKind {
  const type = node?.type
  if (type === "pagebreak") return "break"
  // Paragraphs and quotes flow between lines.
  if (type === "p" || type === "blockquote") return "text"
  if (typeof type === "string" && HEADINGS.has(type)) return "heading"
  // Code, contents lists and record blocks flow between their lines, entries or rows; print sets no
  // break-inside on them. Long tables split between rows too; short ones stay whole (ul-table-keep).
  if (type === "code_block" || type === "toc" || type === "entry") return "rows"
  if (type === "table") return Array.isArray(node?.children) && node.children.length > TABLE_KEEP_ROWS ? "rows" : "keep"
  return "keep"
}

