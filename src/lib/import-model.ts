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

export type ParseImportItemsResult =
  | { ok: true; items: ImportItem[] }
  | { ok: false; error: string }

const KIND_SET = new Set<string>(IMPORT_ITEM_KINDS)
const CONFIDENCE_SET = new Set<string>(IMPORT_CONFIDENCES)
const ENGINE_SET = new Set<string>(IMPORT_ENGINES)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null
}

function asInt(value: unknown): number | null {
  if (typeof value === "number") return Number.isInteger(value) ? value : null
  if (typeof value === "string" && value.trim() !== "" && Number.isInteger(Number(value))) {
    return Number(value)
  }
  return null
}

function asBool(value: unknown): boolean | null {
  if (typeof value === "boolean") return value
  if (typeof value === "string") {
    if (value === "true") return true
    if (value === "false") return false
  }
  return null
}

function asFinite(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value)
  }
  return null
}

type ItemParseResult =
  | { ok: true; item: ImportItem }
  | { ok: false; error: string }

function parseItem(raw: unknown, index: number): ItemParseResult {
  const ctx = `item ${index}`
  if (!isRecord(raw)) return { ok: false, error: `${ctx} must be an object` }

  const kind = asString(raw.kind)
  if (!kind || !KIND_SET.has(kind)) {
    return { ok: false, error: `${ctx} has an invalid 'kind'` }
  }

  const pageValue = raw.page === undefined ? 1 : asInt(raw.page)
  if (pageValue === null || pageValue < 1 || pageValue > MAX_IMPORT_PAGE) {
    return { ok: false, error: `${ctx} (${kind}) has an invalid 'page'` }
  }
  const page = pageValue

  const confidenceValue = raw.confidence === undefined ? "medium" : asString(raw.confidence)
  if (!confidenceValue || !CONFIDENCE_SET.has(confidenceValue)) {
    return { ok: false, error: `${ctx} (${kind}) has an invalid 'confidence'` }
  }
  const confidence = confidenceValue as ImportConfidence

  const engineValue = raw.engine === undefined ? undefined : asString(raw.engine)
  if (engineValue === null || (engineValue !== undefined && !ENGINE_SET.has(engineValue))) {
    return { ok: false, error: `${ctx} (${kind}) has an invalid 'engine'` }
  }

  const base = {
    page,
    confidence,
    ...(engineValue ? { engine: engineValue as ImportEngine } : {}),
  }

  switch (kind) {
    case "heading": {
      const levelValue = raw.level === undefined ? 1 : asInt(raw.level)
      if (levelValue === null || levelValue < 1 || levelValue > 6) {
        return { ok: false, error: `${ctx} (heading) has an invalid 'level'` }
      }
      const textRaw = asString(raw.text)
      if (textRaw === null) {
        return { ok: false, error: `${ctx} (heading) 'text' must be a string` }
      }
      const text = sanitizeImportText(textRaw)
      if (text.length > MAX_IMPORT_HEADING_CHARS) {
        return { ok: false, error: `${ctx} (heading) 'text' exceeds ${MAX_IMPORT_HEADING_CHARS} characters` }
      }
      return { ok: true, item: { ...base, kind, level: levelValue, text } }
    }
    case "paragraph": {
      const textRaw = asString(raw.text)
      if (textRaw === null) {
        return { ok: false, error: `${ctx} (paragraph) 'text' must be a string` }
      }
      const text = sanitizeImportText(textRaw)
      if (text.length > MAX_IMPORT_PARAGRAPH_CHARS) {
        return { ok: false, error: `${ctx} (paragraph) 'text' exceeds ${MAX_IMPORT_PARAGRAPH_CHARS} characters` }
      }
      return { ok: true, item: { ...base, kind, text } }
    }
    case "list": {
      const orderedValue = raw.ordered === undefined ? false : asBool(raw.ordered)
      if (orderedValue === null) {
        return { ok: false, error: `${ctx} (list) 'ordered' must be a boolean` }
      }
      if (!Array.isArray(raw.items)) {
        return { ok: false, error: `${ctx} (list) 'items' must be an array` }
      }
      const startValue = raw.start === undefined ? 1 : asInt(raw.start)
      if (startValue === null || startValue < 1 || startValue > MAX_IMPORT_PAGE) {
        return { ok: false, error: `${ctx} (list) 'start' must be a positive integer` }
      }
      if (raw.items.length > MAX_IMPORT_LIST_ITEMS) {
        return { ok: false, error: `${ctx} (list) has more than ${MAX_IMPORT_LIST_ITEMS} items` }
      }
      const items: string[] = []
      for (let i = 0; i < raw.items.length; i++) {
        const itemRaw = asString(raw.items[i])
        if (itemRaw === null) {
          return { ok: false, error: `${ctx} (list) 'items[${i}]' must be a string` }
        }
        const item = sanitizeImportText(itemRaw)
        if (item.length > MAX_IMPORT_LIST_ITEM_CHARS) {
          return { ok: false, error: `${ctx} (list) 'items[${i}]' exceeds ${MAX_IMPORT_LIST_ITEM_CHARS} characters` }
        }
        items.push(item)
      }
      return { ok: true, item: { ...base, kind, ordered: orderedValue, ...(raw.start !== undefined ? { start: startValue } : {}), items } }
    }
    case "code": {
      const codeRaw = asString(raw.code)
      if (codeRaw === null) {
        return { ok: false, error: `${ctx} (code) 'code' must be a string` }
      }
      const code = sanitizeImportText(codeRaw)
      if (code.length > MAX_IMPORT_CODE_CHARS) {
        return { ok: false, error: `${ctx} (code) 'code' exceeds ${MAX_IMPORT_CODE_CHARS} characters` }
      }
      let language: string | undefined
      if (raw.language !== undefined) {
        const languageRaw = asString(raw.language)
        if (languageRaw === null) {
          return { ok: false, error: `${ctx} (code) 'language' must be a string` }
        }
        language = sanitizeImportText(languageRaw)
        if (language.length > MAX_IMPORT_LANGUAGE_CHARS) {
          return { ok: false, error: `${ctx} (code) 'language' exceeds ${MAX_IMPORT_LANGUAGE_CHARS} characters` }
        }
      }
      return { ok: true, item: { ...base, kind, code, ...(language !== undefined ? { language } : {}) } }
    }
    case "math": {
      const expressionRaw = asString(raw.expression)
      if (expressionRaw === null) {
        return { ok: false, error: `${ctx} (math) 'expression' must be a string` }
      }
      const expression = sanitizeImportText(expressionRaw)
      if (expression.length > MAX_IMPORT_MATH_CHARS) {
        return { ok: false, error: `${ctx} (math) 'expression' exceeds ${MAX_IMPORT_MATH_CHARS} characters` }
      }
      const displayValue = raw.display === undefined ? true : asBool(raw.display)
      if (displayValue === null) {
        return { ok: false, error: `${ctx} (math) 'display' must be a boolean` }
      }
      return { ok: true, item: { ...base, kind, expression, display: displayValue } }
    }
    case "table": {
      let headers: string[] = []
      if (raw.headers !== undefined) {
        if (!Array.isArray(raw.headers)) {
          return { ok: false, error: `${ctx} (table) 'headers' must be an array` }
        }
        if (raw.headers.length > MAX_IMPORT_TABLE_COLS) {
          return { ok: false, error: `${ctx} (table) has more than ${MAX_IMPORT_TABLE_COLS} header columns` }
        }
        for (let i = 0; i < raw.headers.length; i++) {
          const headerRaw = asString(raw.headers[i])
          if (headerRaw === null) {
            return { ok: false, error: `${ctx} (table) 'headers[${i}]' must be a string` }
          }
          const header = sanitizeImportText(headerRaw)
          if (header.length > MAX_IMPORT_CELL_CHARS) {
            return { ok: false, error: `${ctx} (table) 'headers[${i}]' exceeds ${MAX_IMPORT_CELL_CHARS} characters` }
          }
          headers.push(header)
        }
      }
      let rows: string[][] = []
      if (raw.rows !== undefined) {
        if (!Array.isArray(raw.rows)) {
          return { ok: false, error: `${ctx} (table) 'rows' must be an array` }
        }
        if (raw.rows.length > MAX_IMPORT_TABLE_ROWS) {
          return { ok: false, error: `${ctx} (table) has more than ${MAX_IMPORT_TABLE_ROWS} rows` }
        }
        for (let r = 0; r < raw.rows.length; r++) {
          const rowRaw = raw.rows[r]
          if (!Array.isArray(rowRaw)) {
            return { ok: false, error: `${ctx} (table) 'rows[${r}]' must be an array` }
          }
          if (rowRaw.length > MAX_IMPORT_TABLE_COLS) {
            return { ok: false, error: `${ctx} (table) 'rows[${r}]' has more than ${MAX_IMPORT_TABLE_COLS} cells` }
          }
          const row: string[] = []
          for (let c = 0; c < rowRaw.length; c++) {
            const cellRaw = asString(rowRaw[c])
            if (cellRaw === null) {
              return { ok: false, error: `${ctx} (table) 'rows[${r}][${c}]' must be a string` }
            }
            const cell = sanitizeImportText(cellRaw)
            if (cell.length > MAX_IMPORT_CELL_CHARS) {
              return { ok: false, error: `${ctx} (table) 'rows[${r}][${c}]' exceeds ${MAX_IMPORT_CELL_CHARS} characters` }
            }
            row.push(cell)
          }
          rows.push(row)
        }
      }
      return { ok: true, item: { ...base, kind, headers, rows } }
    }
    case "image": {
      const region: Record<string, number> = {}
      for (const field of ["x", "y", "width", "height"] as const) {
        const value = raw[field] === undefined ? 0 : asFinite(raw[field])
        if (value === null || !Number.isFinite(value) || value < 0) {
          return { ok: false, error: `${ctx} (image) '${field}' must be a non-negative number` }
        }
        region[field] = value
      }
      let caption: string | undefined
      if (raw.caption !== undefined) {
        const captionRaw = asString(raw.caption)
        if (captionRaw === null) {
          return { ok: false, error: `${ctx} (image) 'caption' must be a string` }
        }
        caption = sanitizeImportText(captionRaw)
        if (caption.length > MAX_IMPORT_CAPTION_CHARS) {
          return { ok: false, error: `${ctx} (image) 'caption' exceeds ${MAX_IMPORT_CAPTION_CHARS} characters` }
        }
      }
      return {
        ok: true,
        item: {
          ...base,
          kind,
          x: region.x,
          y: region.y,
          width: region.width,
          height: region.height,
          ...(caption !== undefined ? { caption } : {}),
        },
      }
    }
    case "blockquote": {
      const textRaw = asString(raw.text)
      if (textRaw === null) {
        return { ok: false, error: `${ctx} (blockquote) 'text' must be a string` }
      }
      const text = sanitizeImportText(textRaw)
      if (text.length > MAX_IMPORT_BLOCKQUOTE_CHARS) {
        return { ok: false, error: `${ctx} (blockquote) 'text' exceeds ${MAX_IMPORT_BLOCKQUOTE_CHARS} characters` }
      }
      return { ok: true, item: { ...base, kind, text } }
    }
    case "footnote": {
      const textRaw = asString(raw.text)
      if (textRaw === null) {
        return { ok: false, error: `${ctx} (footnote) 'text' must be a string` }
      }
      const text = sanitizeImportText(textRaw)
      if (text.length > MAX_IMPORT_BLOCKQUOTE_CHARS) {
        return { ok: false, error: `${ctx} (footnote) 'text' exceeds ${MAX_IMPORT_BLOCKQUOTE_CHARS} characters` }
      }
      const labelRaw = raw.label === undefined ? undefined : asString(raw.label)
      if (raw.label !== undefined && labelRaw === null) {
        return { ok: false, error: `${ctx} (footnote) 'label' must be a string` }
      }
      return { ok: true, item: { ...base, kind, text, ...(labelRaw !== null && labelRaw !== undefined ? { label: sanitizeImportText(labelRaw, MAX_IMPORT_CAPTION_CHARS).trim() } : {}) } }
    }
    case "hr":
      return { ok: true, item: { ...base, kind } }
    case "pagebreak":
      return { ok: true, item: { ...base, kind } }
    default:
      return { ok: false, error: `${ctx} has an invalid 'kind'` }
  }
}

/**
 * Strictly parse and validate a raw JSON import model (vision responses,
 * persisted models). Engines construct typed items directly and never need
 * this. Fails loudly on shape/limit violations — callers decide whether to
 * retry — and never clamps silently: a clamped table would look trustworthy
 * in the review UI while silently missing cells.
 */
export function parseImportItems(raw: unknown): ParseImportItemsResult {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "expected an array of import items" }
  }
  if (raw.length > MAX_IMPORT_ITEMS) {
    return { ok: false, error: `too many items (max ${MAX_IMPORT_ITEMS})` }
  }

  const items: ImportItem[] = []
  for (let i = 0; i < raw.length; i++) {
    const parsed = parseItem(raw[i], i + 1)
    if (!parsed.ok) return parsed
    items.push(parsed.item)
  }

  if (JSON.stringify(items).length > MAX_IMPORT_SERIALIZED_CHARS) {
    return { ok: false, error: `import model exceeds ${MAX_IMPORT_SERIALIZED_CHARS} characters` }
  }

  return { ok: true, items }
}
