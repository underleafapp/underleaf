import { CALLOUT_VARIANTS, normalizeCalloutVariant } from "../callout-colors"

export { CALLOUT_VARIANTS, normalizeCalloutVariant }
export type { CalloutVariant } from "../callout-colors"

/**
 * The persisted/editor block vocabulary that the Typst exporter understands.
 *
 * This is intentionally kept separate from the renderer table so coverage
 * tests can assert that every canonical editor-facing type has an explicit
 * export contract, including edit-only nodes.
 */
export const TYPST_BLOCK_CONTRACT = {
  paragraph: ["p"],
  headings: ["h1", "h2", "h3", "h4", "h5", "h6"],
  quote: ["blockquote"],
  divider: ["hr"],
  pageBreak: ["pagebreak"],
  code: ["code_block", "code_line", "code_syntax"],
  table: ["table", "tr", "table_row", "td", "th", "table_cell", "table_header_cell"],
  math: ["equation", "inline_equation"],
  callout: ["callout"],
  toc: ["toc"],
  media: ["img", "video", "audio", "file", "media_embed", "placeholder"],
  diagrams: ["mermaid", "drawing"],
  chart: ["barchart"],
  references: ["bibliography", "ref", "cite"],
  theorem: ["theorem"],
  entry: ["entry"],
  toggle: ["toggle"],
  columns: ["column_group", "column"],
  footnotes: ["footnoteDefinition", "footnoteReference", "footnoteInput", "footnote"],
  list: ["li", "lic"],
} as const

export const TYPST_BLOCK_TYPES = Object.values(TYPST_BLOCK_CONTRACT).flat()

export type TypstContractType = (typeof TYPST_BLOCK_TYPES)[number]

export const TYPST_INLINE_CONTRACT = {
  links: ["a"],
  date: ["date"],
  math: ["inline_equation"],
  footnotes: ["footnote", "footnoteReference", "footnoteInput"],
  references: ["ref", "cite"],
} as const

export const TYPST_INLINE_TYPES = Object.values(TYPST_INLINE_CONTRACT).flat()

export const TYPST_MARKS = [
  "bold",
  "italic",
  "underline",
  "strikethrough",
  "highlight",
  "subscript",
  "superscript",
  "kbd",
  "color",
  "backgroundColor",
  "fontSize",
  "fontFamily",
  "fontWeight",
] as const

export function isTypstContractType(value: unknown): value is TypstContractType {
  return typeof value === "string" && (TYPST_BLOCK_TYPES as readonly string[]).includes(value)
}
