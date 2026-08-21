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
import { getDefaultBlockName, type Block, type HeadingLevel } from "@/types/block"

export interface ImportModelToBlocksOptions {
  /**
   * Insert a pagebreak block between content-bearing pages. Defaults to
   * true — PDF imports need page fidelity; other pipelines can disable.
   */
  insertPageBreaks?: boolean
}

const DEFAULT_INSERT_PAGE_BREAKS = true

/**
 * A section cannot accumulate unbounded prose: paragraphs keep arriving page
 * after page. Hard cap keeps the renderer and save payload healthy; the rare
 * overflow is truncated, never failing the import.
 */
const MAX_SECTION_CONTENT_CHARS = 100_000

/**
 * Delimiters the converter leaves behind are literal Typst parse errors
 * (unbalanced group/bracket), so a converted expression must be balanced.
 * Parens are excluded: unmatched parens render literally in Typst math.
 */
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

/**
 * Convert a LaTeX/ASCII math expression to Typst, returning `null` when the
 * result cannot be trusted to compile inside a math block. Demoted math is
 * kept as prose by the mapper instead — a readable equation beats a
 * compile-breaking block.
 *
 * Gate rationale (each check prevents a class of Typst parse errors):
 * - `$` would terminate the enclosing `$...$` early.
 * - any remaining `\` (e.g. laundered `\\` row breaks) is unresolved LaTeX.
 * - bare `begin{...}`/`end{...}` mean an environment survived conversion.
 * - unbalanced `{`/`[` are parse errors; only `( )` render literally.
 */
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
  if (converted.includes("$")) return null
  if (converted.includes("\\")) return null
  // `\begin`/`\end` that survived conversion — possibly letter-spaced by the
  // converter's multi-letter variable splitting ("b e g i n{...}") — mean an
  // environment was not translated.
  if (/\b(?:b\s*e\s*g\s*i\s*n|e\s*n\s*d)\s*(?:\[|\{)/.test(converted)) return null
  if (!hasBalancedDelimiters(converted)) return null
  return converted
}

interface NormalizedTable {
  headers: string[]
  rows: string[][]
}

/**
 * Normalize a raw table into editor-table shape. Never throws: cells are
 * trimmed and clamped, empty rows are dropped, ragged rows are padded or
 * truncated to the header column count, and a single untagged row is adopted
 * as the header row (the common PDF layout). A table left with no columns is
 * skipped by the caller.
 */
function normalizeImportTable(rawHeaders: string[], rawRows: string[][]): NormalizedTable | null {
  const headersSource = rawHeaders
    .map((h) => sanitizeImportText(h, MAX_IMPORT_CELL_CHARS).trim())
    .slice(0, MAX_IMPORT_TABLE_COLS)

  let rows = rawRows
    .map((row) => row.map((cell) => sanitizeImportText(cell, MAX_IMPORT_CELL_CHARS).trim()))
    .map((row) => row.slice(0, MAX_IMPORT_TABLE_COLS))
    .filter((row) => row.some((cell) => cell !== ""))
    .slice(0, MAX_IMPORT_TABLE_ROWS)

  // Tables usually start with a header row. When only an untagged row is
  // present it *is* the header; with multiple data rows and no header the
  // first row must not be stolen (that would misassign every column).
  let headers: string[]
  if (headersSource.length === 0 && rows.length === 1) {
    headers = rows[0]
    rows = []
  } else {
    headers = headersSource
  }

  const cols = headers.length > 0 ? headers.length : (rows[0]?.length ?? 0)
  if (cols === 0) return null

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (row.length < cols) {
      rows[i] = [...row, ...Array.from({ length: cols - row.length }, () => "")]
    } else if (row.length > cols) {
      rows[i] = row.slice(0, cols)
    }
  }

  return { headers, rows }
}

/**
 * Map an import model to editor blocks.
 *
 * Layout rules (flat block model):
 * - prose folds into the nearest open section block, keeping render order;
 * - any standalone item (list, table, code, math, image, quote, hr) closes
 *   the open section; following prose opens a new one;
 * - headings open a section that swallows the following prose;
 * - a pagebreak (synthesized or explicit) closes the open section, so a
 *   paragraph split across pages lands as two sections around the break.
 *
 * Defensive by contract: content is sanitized/clamped and never throws.
 */
export function importModelToBlocks(
  items: ImportItem[],
  options?: ImportModelToBlocksOptions,
): Block[] {
  const insertPageBreaks = options?.insertPageBreaks ?? DEFAULT_INSERT_PAGE_BREAKS
  const blocks: Block[] = []
  let openSection: Block | null = null
  let lastContentPage = 0

  const flushSection = (): void => {
    if (openSection) {
      blocks.push(openSection)
      openSection = null
    }
  }

  const markContent = (page: number): void => {
    lastContentPage = Math.max(lastContentPage, page)
  }

  const pageOf = (item: ImportItem): number => Math.max(1, Math.floor(item.page) || 1)

  const openOrGetSection = (): Block => {
    if (openSection) return openSection
    const section: Block = {
      id: crypto.randomUUID(),
      type: "section",
      name: "Section",
      data: { heading: "", content: "", level: 1 },
    }
    openSection = section
    return section
  }

  const appendSectionText = (text: string, page: number): void => {
    const clean = sanitizeImportText(text, MAX_IMPORT_PARAGRAPH_CHARS).trim()
    if (!clean) return
    const section = openOrGetSection()
    const data = section.data as { heading: string; content: string }
    const joined = data.content ? `${data.content}\n\n${clean}` : clean
    data.content = joined.length > MAX_SECTION_CONTENT_CHARS
      ? joined.slice(0, MAX_SECTION_CONTENT_CHARS)
      : joined
    markContent(page)
  }

  // Engines emit items in order; sort defensively (stable) by page so the
  // pagebreak synthesis below only ever sees ascending pages.
  const sorted = [...items].sort((a, b) => a.page - b.page)

  for (const item of sorted) {
    const page = pageOf(item)

    if (insertPageBreaks && lastContentPage >= 1 && page > lastContentPage) {
      flushSection()
      blocks.push({
        id: crypto.randomUUID(),
        type: "pagebreak",
        name: getDefaultBlockName("pagebreak"),
        data: {},
      })
    }

    switch (item.kind) {
      case "heading": {
        const text = sanitizeImportText(item.text, MAX_IMPORT_HEADING_CHARS).trim()
        if (!text) break
        flushSection()
        const level = Number.isInteger(item.level)
          ? (Math.min(6, Math.max(1, item.level)) as HeadingLevel)
          : (1 as HeadingLevel)
        openSection = {
          id: crypto.randomUUID(),
          type: "section",
          name: text,
          data: { heading: text, content: "", level },
        }
        markContent(page)
        break
      }
      case "paragraph":
        appendSectionText(item.text, page)
        break
      case "list": {
        const listItems = item.items
          .map((i) => sanitizeImportText(i, MAX_IMPORT_LIST_ITEM_CHARS).trim())
          .filter(Boolean)
          .slice(0, MAX_IMPORT_LIST_ITEMS)
        if (listItems.length === 0) break
        flushSection()
        blocks.push({
          id: crypto.randomUUID(),
          type: "list",
          name: getDefaultBlockName("list"),
          data: { ordered: item.ordered, items: listItems, start: item.start ?? 1 },
        })
        markContent(page)
        break
      }
      case "code": {
        const code = sanitizeImportText(item.code, MAX_IMPORT_CODE_CHARS)
        if (!code.trim()) break
        flushSection()
        const language = sanitizeImportText(item.language ?? "", MAX_IMPORT_LANGUAGE_CHARS)
          .trim()
          .toLowerCase()
        blocks.push({
          id: crypto.randomUUID(),
          type: "code",
          name: getDefaultBlockName("code"),
          data: { language: language || "text", code },
        })
        markContent(page)
        break
      }
      case "math": {
        const equation = tryConvertImportMath(item.expression)
        if (equation === null) {
          // Demote: keep the raw expression as readable prose instead of
          // emitting a block that fails the Typst compile.
          appendSectionText(item.expression, page)
          break
        }
        flushSection()
        blocks.push({
          id: crypto.randomUUID(),
          type: "math",
          name: getDefaultBlockName("math"),
          data: { equation, isBlock: item.display !== false, caption: "" },
        })
        markContent(page)
        break
      }
      case "table": {
        const table = normalizeImportTable(item.headers, item.rows)
        if (table === null) break
        flushSection()
        blocks.push({
          id: crypto.randomUUID(),
          type: "table",
          name: getDefaultBlockName("table"),
          data: {
            caption: "",
            headers: table.headers,
            rows: table.rows,
            showHeader: table.headers.length > 0,
          },
        })
        markContent(page)
        break
      }
      case "image": {
        if (!item.file) break
        flushSection()
        blocks.push({
          id: crypto.randomUUID(),
          type: "image",
          name: getDefaultBlockName("image"),
          data: {
            file: item.file,
            preview: item.preview ?? "",
            caption: item.caption ? sanitizeImportText(item.caption, MAX_IMPORT_CAPTION_CHARS).trim() : "",
            width: "100%",
          },
        })
        markContent(page)
        break
      }
      case "blockquote": {
        const quote = sanitizeImportText(item.text, MAX_IMPORT_BLOCKQUOTE_CHARS).trim()
        if (!quote) break
        flushSection()
        blocks.push({
          id: crypto.randomUUID(),
          type: "blockquote",
          name: getDefaultBlockName("blockquote"),
          data: { quote, variant: "bordered" },
        })
        markContent(page)
        break
      }
      case "footnote": {
        const content = sanitizeImportText(item.text, MAX_IMPORT_BLOCKQUOTE_CHARS).trim()
        if (!content) break
        flushSection()
        blocks.push({
          id: crypto.randomUUID(),
          type: "footnote",
          name: getDefaultBlockName("footnote"),
          data: { content, ...(item.label ? { label: sanitizeImportText(item.label, MAX_IMPORT_CAPTION_CHARS).trim() } : {}) },
        })
        markContent(page)
        break
      }
      case "hr":
        flushSection()
        blocks.push({
          id: crypto.randomUUID(),
          type: "hr",
          name: getDefaultBlockName("hr"),
          data: {},
        })
        markContent(page)
        break
      case "pagebreak":
        flushSection()
        blocks.push({
          id: crypto.randomUUID(),
          type: "pagebreak",
          name: getDefaultBlockName("pagebreak"),
          data: {},
        })
        break
    }
  }

  flushSection()
  return blocks
}
