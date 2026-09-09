import { convertLatexToTypstMath } from "@/lib/templates/markdown"
import {
  MAX_IMPORT_BLOCKQUOTE_CHARS,
  MAX_IMPORT_CAPTION_CHARS,
  MAX_IMPORT_CELL_CHARS,
  MAX_IMPORT_CODE_CHARS,
  MAX_IMPORT_HEADING_CHARS,
  MAX_IMPORT_LANGUAGE_CHARS,
  MAX_IMPORT_LIST_ITEM_CHARS,
  MAX_IMPORT_LIST_ITEMS,
  MAX_IMPORT_MATH_CHARS,
  MAX_IMPORT_PARAGRAPH_CHARS,
  MAX_IMPORT_TABLE_COLS,
  MAX_IMPORT_TABLE_ROWS,
  sanitizeImportText,
  type ImportItem,
} from "@/lib/import-model"
import type { Value } from "platejs"
import { uploadWithRetry } from "@/lib/upload-service"

export interface ImportModelToPlateOptions {
  insertPageBreaks?: boolean
}

const DEFAULT_INSERT_PAGE_BREAKS = true

function hasBalancedDelimiters(value: string): boolean {
  let braces = 0
  let brackets = 0
  for (const ch of value) {
    if (ch === "{") braces++
    else if (ch === "}") braces--
    else if (ch === "[") brackets++
    else if (ch === "]") brackets--
    if (braces < 0 || brackets < 0) return false
  }
  return braces === 0 && brackets === 0
}

export function tryConvertImportMath(expression: string): string | null {
  const source = sanitizeImportText(expression)
  if (!source) return null
  let converted: string
  try {
    converted = convertLatexToTypstMath(source).trim()
  } catch {
    return null
  }
  if (!converted || converted.length > MAX_IMPORT_MATH_CHARS) return null
  if (converted.includes("$") || converted.includes("\\")) return null
  if (/\b(?:b\s*e\s*g\s*i\s*n|e\s*n\s*d)\s*(?:\[|\{)/.test(converted)) return null
  return hasBalancedDelimiters(converted) ? converted : null
}

interface NormalizedTable {
  headers: string[]
  rows: string[][]
}

function normalizeImportTable(rawHeaders: unknown, rawRows: unknown): NormalizedTable | null {
  const headersSource = (Array.isArray(rawHeaders) ? rawHeaders : [])
    .map((header) => typeof header === "string" ? sanitizeImportText(header, MAX_IMPORT_CELL_CHARS).trim() : "")
    .slice(0, MAX_IMPORT_TABLE_COLS)
  let rows = (Array.isArray(rawRows) ? rawRows : [])
    .filter(Array.isArray)
    .map((row) => row.map((cell) => typeof cell === "string" ? sanitizeImportText(cell, MAX_IMPORT_CELL_CHARS).trim() : ""))
    .map((row) => row.slice(0, MAX_IMPORT_TABLE_COLS))
    .filter((row) => row.some(Boolean))
    .slice(0, MAX_IMPORT_TABLE_ROWS)

  const headers = headersSource
  const columns = headers.length || rows[0]?.length || 0
  if (columns === 0) return null
  rows = rows.map((row) => row.length < columns
    ? [...row, ...Array.from({ length: columns - row.length }, () => "")]
    : row.slice(0, columns))
  return { headers, rows }
}

export function importModelToPlateValue(items: ImportItem[], options: ImportModelToPlateOptions = {}): Value {
  const insertPageBreaks = options.insertPageBreaks ?? DEFAULT_INSERT_PAGE_BREAKS
  const value: Value = []
  let lastRenderedPage: number | null = null
  let sequence = 0
  const text = (content: string) => [{ text: content }]
  const idFor = (item: ImportItem, suffix: string) => `${item.id || `${item.source || "import"}-${sequence}`}-${suffix}`
  const push = (node: Record<string, unknown>) => value.push(node as Value[number])
  const pushPageBreak = (item: ImportItem) => push({
    id: idFor(item, `pagebreak-${sequence++}`),
    type: "pagebreak",
    children: [{ text: "" }],
  })

  for (const item of [...items].sort((a, b) => a.page - b.page)) {
    const page = Math.max(1, Math.floor(item.page) || 1)
    // Explicit page-break items already encode the page transition. Adding an
    // automatic break before them produces two blank separators. Likewise,
    // malformed/empty items must not establish a page boundary by themselves.
    if (insertPageBreaks && item.kind !== "pagebreak" && lastRenderedPage !== null && page > lastRenderedPage) {
      pushPageBreak(item)
    }
    const outputBeforeItem = value.length
    const id = idFor(item, `${item.kind}-${sequence++}`)
    switch (item.kind) {
      case "heading": {
        const heading = sanitizeImportText(item.text, MAX_IMPORT_HEADING_CHARS).trim()
        if (heading) push({ id, type: `h${Math.min(6, Math.max(1, item.level || 1))}`, children: text(heading) })
        break
      }
      case "paragraph": {
        const paragraph = sanitizeImportText(item.text, MAX_IMPORT_PARAGRAPH_CHARS).trim()
        if (paragraph) push({ id, type: "p", children: text(paragraph) })
        break
      }
      case "list": {
        const entries = item.items.map((entry) => sanitizeImportText(entry, MAX_IMPORT_LIST_ITEM_CHARS).trim()).filter(Boolean).slice(0, MAX_IMPORT_LIST_ITEMS)
        entries.forEach((entry, index) => push({
          id: `${id}-${index}`,
          type: "p",
          listStyleType: item.ordered ? "decimal" : "disc",
          indent: 1,
          children: text(entry),
        }))
        break
      }
      case "code": {
        const code = sanitizeImportText(item.code, MAX_IMPORT_CODE_CHARS)
        if (code.trim()) push({
          id,
          type: "code_block",
          lang: sanitizeImportText(item.language ?? "text", MAX_IMPORT_LANGUAGE_CHARS).trim().toLowerCase() || "text",
          children: code.split("\n").map((line) => ({ type: "code_line", children: text(line) })),
        })
        break
      }
      case "math": {
        const equation = tryConvertImportMath(item.expression)
        if (equation) push({ id, type: "equation", texExpression: equation, children: [{ text: "" }] })
        else {
          const fallback = sanitizeImportText(item.expression, MAX_IMPORT_PARAGRAPH_CHARS).trim()
          if (fallback) push({ id, type: "p", children: text(fallback) })
        }
        break
      }
      case "table": {
        const table = normalizeImportTable(item.headers, item.rows)
        if (table) push({
          id,
          type: "table",
          children: [
            ...(table.headers.length ? [{ type: "tr", children: table.headers.map((header) => ({ type: "th", children: text(header) })) }] : []),
            ...table.rows.map((row) => ({ type: "tr", children: row.map((cell) => ({ type: "td", children: text(cell) })) })),
          ],
        })
        break
      }
      case "image": {
        const caption = item.caption ? sanitizeImportText(item.caption, MAX_IMPORT_CAPTION_CHARS).trim() : ""
        if (item.file) push({
          id,
          type: "img",
          url: item.preview ?? "",
          ...(caption ? { caption: text(caption) } : {}),
          file: item.file,
          children: [{ text: "" }],
        })
        break
      }
      case "blockquote": {
        const quote = sanitizeImportText(item.text, MAX_IMPORT_BLOCKQUOTE_CHARS).trim()
        if (quote) push({ id, type: "blockquote", children: [{ id: `${id}-text`, type: "p", children: text(quote) }] })
        break
      }
      case "footnote": {
        const note = sanitizeImportText(item.text, MAX_IMPORT_BLOCKQUOTE_CHARS).trim()
        if (note) push({ id, type: "footnote", label: item.label ? sanitizeImportText(item.label, MAX_IMPORT_CAPTION_CHARS).trim() : undefined, children: text(note) })
        break
      }
      case "hr":
        push({ id, type: "hr", children: [{ text: "" }] })
        break
      case "pagebreak":
        pushPageBreak(item)
        break
    }
    if (value.length > outputBeforeItem) lastRenderedPage = page
  }
  return value
}

/** Upload transient import files before the Plate value crosses persistence. */
export async function materializeImportedPlateImages(value: Value, draftId: string): Promise<Value> {
  const images: Record<string, unknown>[] = []
  const visit = (node: unknown): void => {
    if (!node || typeof node !== "object") return
    const record = node as Record<string, unknown>
    if (record.type === "img" && typeof File !== "undefined" && record.file instanceof File) images.push(record)
    if (Array.isArray(record.children)) record.children.forEach(visit)
  }
  value.forEach(visit)
  await Promise.all(images.map(async (node, index) => {
    const result = await uploadWithRetry(String(node.id || `import-image-${index + 1}`), node.file as File, {
      type: "draft-image",
      draftId,
      compress: true,
    })
    node.url = result.url
    delete node.file
    delete node.preview
  }))
  return value
}
