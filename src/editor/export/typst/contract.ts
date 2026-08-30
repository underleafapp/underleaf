/**
 * The persisted/editor block vocabulary that the Typst exporter understands.
 *
 * This is intentionally kept separate from the renderer table so coverage
 * tests can assert that every editor-facing type has an explicit export
 * contract, including aliases and edit-only nodes.
 */
export const TYPST_BLOCK_CONTRACT = {
  paragraph: ["p", "paragraph"],
  headings: ["h1", "h2", "h3", "h4", "h5", "h6"],
  quote: ["blockquote"],
  divider: ["hr"],
  pageBreak: ["pagebreak", "page_break"],
  code: ["code_block", "code_line", "code_syntax"],
  table: ["table", "tr", "table_row", "td", "th", "table_cell", "table_header_cell"],
  math: ["equation", "inline_equation"],
  callout: ["callout"],
  toc: ["toc"],
  media: ["img", "image", "video", "audio", "file", "media_embed", "placeholder"],
  diagrams: ["mermaid", "drawing"],
  chart: ["barchart", "chart"],
  toggle: ["toggle"],
  columns: ["column_group", "column"],
  academic: ["problem", "problem_question", "problem_solution", "definition", "definition_title", "definition_content"],
  footnotes: ["footnoteDefinition", "footnote_definition", "footnoteReference", "footnoteInput", "footnote", "footnote_reference"],
  list: ["li", "lic"],
} as const

export const TYPST_BLOCK_TYPES = Object.values(TYPST_BLOCK_CONTRACT).flat()

export type TypstContractType = (typeof TYPST_BLOCK_TYPES)[number]

export const TYPST_INLINE_CONTRACT = {
  links: ["a"],
  date: ["date"],
  math: ["inline_equation"],
  footnotes: ["footnote", "footnote_reference", "footnoteReference", "footnoteInput"],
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

export const CALLOUT_VARIANTS = {
  info: { fill: "#eff6ff", accent: "#3b82f6" },
  warning: { fill: "#fffbeb", accent: "#f59e0b" },
  tip: { fill: "#ecfeff", accent: "#06b6d4" },
  note: { fill: "#f8fafc", accent: "#64748b" },
  success: { fill: "#f0fdf4", accent: "#22c55e" },
  error: { fill: "#fef2f2", accent: "#ef4444" },
} as const

export type CalloutVariant = keyof typeof CALLOUT_VARIANTS

export function normalizeCalloutVariant(value: unknown): CalloutVariant {
  if (value === "danger") return "error"
  if (typeof value === "string" && value in CALLOUT_VARIANTS) {
    return value as CalloutVariant
  }
  return "note"
}

export function isTypstContractType(value: unknown): value is TypstContractType {
  return typeof value === "string" && (TYPST_BLOCK_TYPES as readonly string[]).includes(value)
}
