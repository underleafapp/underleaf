/**
 * Intermediate document model shared by every reverse-import pipeline (PDF
 * text-layer extraction, PDF vision reconstruction, future DOCX/HTML).
 * Engines produce `ImportItem[]`; the Plate mapper turns them into native
 * editor nodes without an intermediate persistence model.
 *
 * Every item carries the source `page` (1-based) and a `confidence` level so
 * the review UI can flag uncertain reconstructions. All text fields are
 * control-character-stripped (`sanitizeImportText`) before use.
 */

export type ImportSource = "pdf" | "docx"

export type ImportConfidence = "high" | "medium" | "low"

export type ImportEngine = "text" | "docx" | "local-ocr" | "vision"

export type ImportPageStatus = "text" | "docx" | "local-ocr" | "cloud-vision" | "blank" | "skipped" | "failed"

export type ImportWarningSeverity = "info" | "warning" | "error"

export interface ImportWarning {
  code: string
  message: string
  severity: ImportWarningSeverity
  page?: number
  itemId?: string
}

export interface ImportStats {
  itemCount: number
  pageCount: number
  nodeCount: number
  imageCount: number
  warningCount: number
  durationMs?: number
}

export type ImportItemKind =
  | "heading"
  | "paragraph"
  | "list"
  | "code"
  | "math"
  | "table"
  | "image"
  | "blockquote"
  | "footnote"
  | "hr"
  | "pagebreak"

export const IMPORT_ITEM_KINDS: readonly ImportItemKind[] = [
  "heading",
  "paragraph",
  "list",
  "code",
  "math",
  "table",
  "image",
  "blockquote",
  "footnote",
  "hr",
  "pagebreak",
]

export const IMPORT_CONFIDENCES: readonly ImportConfidence[] = ["high", "medium", "low"]
export const IMPORT_ENGINES: readonly ImportEngine[] = ["text", "docx", "local-ocr", "vision"]

// Sane upper bounds for every importable payload. Engines never exceed them;
// `parseImportItems` enforces them strictly (vision responses), and the
// mapper re-clamps defensively (never throws on content).
export const MAX_IMPORT_PAGE = 10_000
export const MAX_IMPORT_ITEMS = 2_000
export const MAX_IMPORT_SERIALIZED_CHARS = 256_000
export const MAX_IMPORT_HEADING_CHARS = 2_000
export const MAX_IMPORT_PARAGRAPH_CHARS = 20_000
export const MAX_IMPORT_LIST_ITEMS = 200
export const MAX_IMPORT_LIST_ITEM_CHARS = 2_000
export const MAX_IMPORT_CODE_CHARS = 50_000
export const MAX_IMPORT_LANGUAGE_CHARS = 50
export const MAX_IMPORT_MATH_CHARS = 3_000
export const MAX_IMPORT_TABLE_ROWS = 200
export const MAX_IMPORT_TABLE_COLS = 30
export const MAX_IMPORT_CELL_CHARS = 500
export const MAX_IMPORT_CAPTION_CHARS = 500
export const MAX_IMPORT_BLOCKQUOTE_CHARS = 10_000

interface ImportItemBase {
  /** Stable identifier within one import attempt. */
  id?: string
  /** Source pipeline that produced the item. */
  source?: ImportSource
  /** 1-based page number this item was extracted from. */
  page: number
  /** Confidence in the reconstruction; drives review-UI flags. */
  confidence: ImportConfidence
  /** Which engine produced this item. Defaults to "text". */
  engine?: ImportEngine
  /**
   * First-line y in page units, set by the text engine for reading-position
   * ordering (figures interleave with the prose around them). Vision items
   * omit it and sort to the end of their page's deterministic items.
   */
  y?: number
}

export interface HeadingImportItem extends ImportItemBase {
  kind: "heading"
  /** 1-6, mirroring the editor's heading levels. */
  level: number
  text: string
}

export interface ParagraphImportItem extends ImportItemBase {
  kind: "paragraph"
  /** Markdown-rich prose (rendered by the section block's markdown support). */
  text: string
}

export interface ListImportItem extends ImportItemBase {
  kind: "list"
  ordered: boolean
  /** Original first number for ordered lists, when available. */
  start?: number
  items: string[]
}

export interface CodeImportItem extends ImportItemBase {
  kind: "code"
  code: string
  /** One of the editor's known languages, or absent for plain text. */
  language?: string
}

export interface MathImportItem extends ImportItemBase {
  kind: "math"
  /** LaTeX or Typst-mappable ASCII; converted via the existing converter. */
  expression: string
  display: boolean
}

export interface TableImportItem extends ImportItemBase {
  kind: "table"
  headers: string[]
  rows: string[][]
}

export interface ImageImportItem extends ImportItemBase {
  kind: "image"
  /** Region in PDF page coordinates at the extraction's CSS-px scale. */
  x: number
  y: number
  width: number
  height: number
  caption?: string
  /** Rasterized PNG/JPEG of the region. Set by the raster phase; transport-only. */
  file?: File
  preview?: string
}

export interface BlockquoteImportItem extends ImportItemBase {
  kind: "blockquote"
  text: string
}

export interface FootnoteImportItem extends ImportItemBase {
  kind: "footnote"
  text: string
  label?: string
}

export interface HrImportItem extends ImportItemBase {
  kind: "hr"
}

export interface PageBreakImportItem extends ImportItemBase {
  kind: "pagebreak"
}

export type ImportItem =
  | HeadingImportItem
  | ParagraphImportItem
  | ListImportItem
  | CodeImportItem
  | MathImportItem
  | TableImportItem
  | ImageImportItem
  | BlockquoteImportItem
  | FootnoteImportItem
  | HrImportItem
  | PageBreakImportItem

export interface PdfPageInfo {
  number: number
  /** Which engine produced this page's content. */
  engine: ImportEngine | "blank" | "failed"
  status?: ImportPageStatus
  /** Optional quality signal for deterministic or AI reconstruction. */
  confidence?: ImportConfidence
  /** Human-readable reasons the page may need review. */
  warnings?: string[]
}

export interface PdfImportResult {
  items: ImportItem[]
  title: string
  totalPages: number
  /** Per-page engine metadata for the review UI (blank/failed pages too). */
  pages: PdfPageInfo[]
  warnings?: ImportWarning[]
  stats?: ImportStats
}

/** Shared result shape used by PDF and DOCX importers. */
export interface DocumentImportResult extends PdfImportResult {
  source: ImportSource
}

/** Release temporary raster previews that were not adopted by an image block. */
export function releaseImportPreviews(items: ImportItem[], keep = new Set<string>()): void {
  const released = new Set<string>()
  for (const item of items) {
    if (item.kind !== "image" || !item.preview || keep.has(item.preview) || released.has(item.preview)) continue
    if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(item.preview)
    }
    released.add(item.preview)
  }
}

const CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

/**
 * Strip control characters (keeping \n and \t) and truncate to `max` chars.
 * Deliberately does not trim — code blocks must keep leading whitespace —
 * callers trim prose fields as appropriate.
 */
export function sanitizeImportText(value: string, max = Number.MAX_SAFE_INTEGER): string {
  const cleaned = value.replace(CONTROL_CHAR_RE, "")
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned
}
