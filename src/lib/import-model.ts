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

import { z } from "zod"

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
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

/**
 * Import-item wire schemas. Zod objects intentionally use their default
 * strip-unknown behavior: `parseImportItems` is an external-data boundary,
 * while locally-created items may additionally carry `id`, `source`, `y`,
 * `file`, and `preview` for the client/review pipeline.
 */
const optionalIntegerInput = (min: number, max: number) => z.preprocess(
  (value) => value === undefined ? undefined : asInt(value),
  z.number().int().min(min).max(max).optional(),
)
const nonNegativeInput = z.preprocess((value) => value === undefined ? 0 : asFinite(value), z.number().finite().nonnegative())
const sanitized = (max: number) => z.string().transform((value) => sanitizeImportText(value)).pipe(z.string().max(max))
const baseSchema = {
  page: z.preprocess((value) => value === undefined ? 1 : asInt(value), z.number().int().min(1).max(MAX_IMPORT_PAGE)),
  confidence: z.preprocess((value) => value === undefined ? "medium" : value, z.enum(IMPORT_CONFIDENCES as [ImportConfidence, ...ImportConfidence[]])),
  engine: z.enum(IMPORT_ENGINES as [ImportEngine, ...ImportEngine[]]).optional(),
}

const headingSchema = z.object({
  ...baseSchema,
  kind: z.literal("heading"),
  level: z.preprocess((value) => value === undefined ? 1 : asInt(value), z.number().int().min(1).max(6)),
  text: sanitized(MAX_IMPORT_HEADING_CHARS),
})

const paragraphSchema = z.object({
  ...baseSchema,
  kind: z.literal("paragraph"),
  text: sanitized(MAX_IMPORT_PARAGRAPH_CHARS),
})

const listSchema = z.object({
  ...baseSchema,
  kind: z.literal("list"),
  ordered: z.preprocess((value) => value === undefined ? false : asBool(value), z.boolean()),
  start: optionalIntegerInput(1, MAX_IMPORT_PAGE),
  items: z.array(sanitized(MAX_IMPORT_LIST_ITEM_CHARS)).max(MAX_IMPORT_LIST_ITEMS),
})

const codeSchema = z.object({
  ...baseSchema,
  kind: z.literal("code"),
  code: sanitized(MAX_IMPORT_CODE_CHARS),
  language: sanitized(MAX_IMPORT_LANGUAGE_CHARS).transform((value) => value || undefined).optional(),
})

const mathSchema = z.object({
  ...baseSchema,
  kind: z.literal("math"),
  expression: sanitized(MAX_IMPORT_MATH_CHARS),
  display: z.preprocess((value) => value === undefined ? true : asBool(value), z.boolean()),
})

const tableCell = sanitized(MAX_IMPORT_CELL_CHARS)
const tableSchema = z.object({
  ...baseSchema,
  kind: z.literal("table"),
  headers: z.array(tableCell).max(MAX_IMPORT_TABLE_COLS).default([]),
  rows: z.array(z.array(tableCell).max(MAX_IMPORT_TABLE_COLS)).max(MAX_IMPORT_TABLE_ROWS).default([]),
}).superRefine((table, ctx) => {
  const columnCount = table.headers.length > 0 ? table.headers.length : table.rows[0]?.length ?? 0
  for (let index = 0; index < table.rows.length; index++) {
    if (table.rows[index].length !== columnCount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rows", index],
        message: `has ${table.rows[index].length} columns but expected ${columnCount}`,
      })
    }
  }
})

const imageSchema = z.object({
  ...baseSchema,
  kind: z.literal("image"),
  x: nonNegativeInput,
  y: nonNegativeInput,
  width: nonNegativeInput,
  height: nonNegativeInput,
  caption: sanitized(MAX_IMPORT_CAPTION_CHARS).optional(),
})

const blockquoteSchema = z.object({
  ...baseSchema,
  kind: z.literal("blockquote"),
  text: sanitized(MAX_IMPORT_BLOCKQUOTE_CHARS),
})

const footnoteSchema = z.object({
  ...baseSchema,
  kind: z.literal("footnote"),
  text: sanitized(MAX_IMPORT_BLOCKQUOTE_CHARS),
  label: sanitized(MAX_IMPORT_CAPTION_CHARS).transform((value) => value.trim()).optional(),
})

const hrSchema = z.object({ ...baseSchema, kind: z.literal("hr") })
const pagebreakSchema = z.object({ ...baseSchema, kind: z.literal("pagebreak") })

/** Public schema for external import payloads; client-only fields are not part of this schema. */
export const IMPORT_ITEM_SCHEMA = z.discriminatedUnion("kind", [
  headingSchema,
  paragraphSchema,
  listSchema,
  codeSchema,
  mathSchema,
  tableSchema,
  imageSchema,
  blockquoteSchema,
  footnoteSchema,
  hrSchema,
  pagebreakSchema,
])

export const IMPORT_ITEMS_SCHEMA = z.array(IMPORT_ITEM_SCHEMA).max(MAX_IMPORT_ITEMS)

/**
 * Schema for the OCR blocks endpoint. Vision cannot crop images or synthesize
 * page breaks, so those two import kinds are intentionally excluded here.
 * Fields omitted by a model are still accepted by `parseImportItems`, which
 * applies the historical defaults after the provider response is received.
 */
export const IMPORT_BLOCKS_JSON_SCHEMA: Record<string, unknown> = {
  type: "array",
  maxItems: MAX_IMPORT_ITEMS,
  items: {
    anyOf: [
      {
        type: "object",
        additionalProperties: false,
        properties: {
          kind: { enum: ["heading"] },
          level: { type: "integer", minimum: 1, maximum: 6 },
          text: { type: "string", maxLength: MAX_IMPORT_HEADING_CHARS },
        },
        required: ["kind", "level", "text"],
      },
      {
        type: "object",
        additionalProperties: false,
        properties: {
          kind: { enum: ["paragraph"] },
          text: { type: "string", maxLength: MAX_IMPORT_PARAGRAPH_CHARS },
        },
        required: ["kind", "text"],
      },
      {
        type: "object",
        additionalProperties: false,
        properties: {
          kind: { enum: ["list"] },
          ordered: { type: "boolean" },
          start: { type: "integer", minimum: 1, maximum: MAX_IMPORT_PAGE },
          items: { type: "array", maxItems: MAX_IMPORT_LIST_ITEMS, items: { type: "string", maxLength: MAX_IMPORT_LIST_ITEM_CHARS } },
        },
        required: ["kind", "ordered", "start", "items"],
      },
      {
        type: "object",
        additionalProperties: false,
        properties: {
          kind: { enum: ["code"] },
          code: { type: "string", maxLength: MAX_IMPORT_CODE_CHARS },
          language: { type: "string", maxLength: MAX_IMPORT_LANGUAGE_CHARS },
        },
        required: ["kind", "code", "language"],
      },
      {
        type: "object",
        additionalProperties: false,
        properties: {
          kind: { enum: ["math"] },
          expression: { type: "string", maxLength: MAX_IMPORT_MATH_CHARS },
          display: { type: "boolean" },
        },
        required: ["kind", "expression", "display"],
      },
      {
        type: "object",
        additionalProperties: false,
        properties: {
          kind: { enum: ["table"] },
          headers: { type: "array", maxItems: MAX_IMPORT_TABLE_COLS, items: { type: "string", maxLength: MAX_IMPORT_CELL_CHARS } },
          rows: { type: "array", maxItems: MAX_IMPORT_TABLE_ROWS, items: { type: "array", maxItems: MAX_IMPORT_TABLE_COLS, items: { type: "string", maxLength: MAX_IMPORT_CELL_CHARS } } },
        },
        required: ["kind", "headers", "rows"],
      },
      {
        type: "object",
        additionalProperties: false,
        properties: {
          kind: { enum: ["blockquote"] },
          text: { type: "string", maxLength: MAX_IMPORT_BLOCKQUOTE_CHARS },
        },
        required: ["kind", "text"],
      },
      {
        type: "object",
        additionalProperties: false,
        properties: { kind: { enum: ["hr"] } },
        required: ["kind"],
      },
    ],
  },
}

function issueMessage(raw: Record<string, unknown>, index: number, issue: z.ZodIssue): string {
  const ctx = `item ${index}`
  const kind = typeof raw.kind === "string" ? raw.kind : "item"
  const path = issue.path
  const field = path[0] === undefined ? undefined : String(path[0])
  const code = String(issue.code)
  if (field === "kind") return `${ctx} has an invalid 'kind'`
  if (field === "page") return `${ctx} (${kind}) has an invalid 'page'`
  if (field === "confidence") return `${ctx} (${kind}) has an invalid 'confidence'`
  if (field === "engine") return `${ctx} (${kind}) has an invalid 'engine'`
  if (kind === "heading" && field === "level") return `${ctx} (heading) has an invalid 'level'`
  if (kind === "list" && field === "ordered") return `${ctx} (list) 'ordered' must be a boolean`
  if (kind === "list" && field === "start") return `${ctx} (list) 'start' must be a positive integer`
  if (kind === "list" && field === "items") {
    if (path.length === 1 && code === "too_big") return `${ctx} (list) has more than ${MAX_IMPORT_LIST_ITEMS} items`
    if (path.length > 1) {
      const itemIndex = String(path[1])
      if (code === "invalid_type" || code === "invalid_value") return `${ctx} (list) 'items[${itemIndex}]' must be a string`
      return `${ctx} (list) 'items[${itemIndex}]' exceeds ${MAX_IMPORT_LIST_ITEM_CHARS} characters`
    }
    return `${ctx} (list) 'items' must be an array`
  }
  if (kind === "code" && field === "code") return code === "invalid_type" || code === "invalid_value" ? `${ctx} (code) 'code' must be a string` : `${ctx} (code) 'code' exceeds ${MAX_IMPORT_CODE_CHARS} characters`
  if (kind === "code" && field === "language") return code === "invalid_type" || code === "invalid_value" ? `${ctx} (code) 'language' must be a string` : `${ctx} (code) 'language' exceeds ${MAX_IMPORT_LANGUAGE_CHARS} characters`
  if (kind === "math" && field === "expression") return code === "invalid_type" || code === "invalid_value" ? `${ctx} (math) 'expression' must be a string` : `${ctx} (math) 'expression' exceeds ${MAX_IMPORT_MATH_CHARS} characters`
  if (kind === "math" && field === "display") return `${ctx} (math) 'display' must be a boolean`
  if (kind === "image" && ["x", "y", "width", "height"].includes(String(field))) return `${ctx} (image) '${String(field)}' must be a non-negative number`
  if (kind === "image" && field === "caption") return code === "invalid_type" || code === "invalid_value" ? `${ctx} (image) 'caption' must be a string` : `${ctx} (image) 'caption' exceeds ${MAX_IMPORT_CAPTION_CHARS} characters`
  if ((kind === "paragraph" || kind === "heading" || kind === "blockquote" || kind === "footnote") && field === "text") {
    const max = kind === "paragraph" ? MAX_IMPORT_PARAGRAPH_CHARS : kind === "heading" ? MAX_IMPORT_HEADING_CHARS : MAX_IMPORT_BLOCKQUOTE_CHARS
    return code === "invalid_type" || code === "invalid_value" ? `${ctx} (${kind}) 'text' must be a string` : `${ctx} (${kind}) 'text' exceeds ${max} characters`
  }
  if (kind === "footnote" && field === "label") return `${ctx} (footnote) 'label' must be a string`
  if (kind === "table" && field === "headers") {
    if ((code === "invalid_type" || code === "invalid_value") && path.length === 1) return `${ctx} (table) 'headers' must be an array`
    if (code === "too_big" && path.length === 1) return `${ctx} (table) has more than ${MAX_IMPORT_TABLE_COLS} header columns`
    const at = String(path[1])
    return code === "invalid_type" || code === "invalid_value" ? `${ctx} (table) 'headers[${at}]' must be a string` : `${ctx} (table) 'headers[${at}]' exceeds ${MAX_IMPORT_CELL_CHARS} characters`
  }
  if (kind === "table" && field === "rows") {
    if ((code === "invalid_type" || code === "invalid_value") && path.length === 1) return `${ctx} (table) 'rows' must be an array`
    if (code === "too_big" && path.length === 1) return `${ctx} (table) has more than ${MAX_IMPORT_TABLE_ROWS} rows`
    const row = String(path[1])
    if (code === "custom") return `${ctx} (table) 'rows[${row}]' ${issue.message}`
    if (path.length === 2 && code === "too_big") {
      const rowValue = Array.isArray(raw.rows) ? raw.rows[Number(path[1])] : undefined
      return `${ctx} (table) 'rows[${row}]' has ${Array.isArray(rowValue) ? rowValue.length : 0} cells`
        + `; maximum is ${MAX_IMPORT_TABLE_COLS}`
    }
    if (path.length === 2 && (code === "invalid_type" || code === "invalid_value")) return `${ctx} (table) 'rows[${row}]' must be an array`
    if (path.length >= 3) {
      const col = String(path[2])
      if (code === "too_big") return `${ctx} (table) 'rows[${row}][${col}]' exceeds ${MAX_IMPORT_CELL_CHARS} characters`
      return code === "invalid_type" || code === "invalid_value" ? `${ctx} (table) 'rows[${row}][${col}]' must be a string` : `${ctx} (table) 'rows[${row}][${col}]' exceeds ${MAX_IMPORT_CELL_CHARS} characters`
    }
  }
  return `${ctx} (${kind}) ${issue.message}`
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
    if (!isRecord(raw[i])) return { ok: false, error: `item ${i + 1} must be an object` }
    const parsed = IMPORT_ITEM_SCHEMA.safeParse(raw[i])
    if (!parsed.success) {
      return { ok: false, error: issueMessage(raw[i], i + 1, parsed.error.issues[0]) }
    }
    items.push(parsed.data as ImportItem)
  }

  if (JSON.stringify(items).length > MAX_IMPORT_SERIALIZED_CHARS) {
    return { ok: false, error: `import model exceeds ${MAX_IMPORT_SERIALIZED_CHARS} characters` }
  }

  return { ok: true, items }
}
