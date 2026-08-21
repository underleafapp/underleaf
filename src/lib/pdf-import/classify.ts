import type { ImportItem } from "@/lib/import-model"
import { median, type RawLine } from "./line-model"
import {
  findTableRowGroups,
  groupRows,
  rowGroupCells,
  sharedColumnStarts as sharedStarts,
  type RowGroup,
} from "./table-rows"

/**
 * Classifies cleaned, column-reordered lines into import items: headings,
 * paragraphs, lists, tables, math, and code.
 *
 * Heuristics are deliberately conservative: when in doubt, text stays a
 * paragraph — prose is never lost, only structure. The vision engine handles
 * the hard cases the text layer cannot express (scanned content, complex
 * math layout).
 */

export interface ClassifyOptions {
  /** Heading size ratio vs the page's median body size. */
  headingRatio?: number
  /** Paragraph break when a line gap exceeds this multiple of the median gap. */
  paragraphGapFactor?: number
  /** Minimum math-symbol density for a line to count as display math. */
  mathSymbolRatio?: number
  /** Minimum lines for a code candidate. */
  minCodeLines?: number
}

const DEFAULT_HEADING_RATIO = 1.35
const DEFAULT_PARAGRAPH_GAP_FACTOR = 1.7
const DEFAULT_MATH_SYMBOL_RATIO = 0.3
const DEFAULT_MIN_CODE_LINES = 3

// Display-math symbols. Letters/digits are deliberately excluded — prose
// equations ("where x = 1") must stay paragraphs; only symbol-dense lines
// qualify. Superscripts (²³¹) are included: they mark real formulas.
const MATH_SYMBOLS = new Set(
  "+-=*/><&|±−×÷∑∫∏√∞π≈≠≤≥→←↔⇒⇔∈∉⊂⊃∪∩∂∇Δ²³¹°′″·∙…{}[]()^_!?:;.,'\"".split(""),
)

const BULLET_RE = /^[•▪‣◦·‒–—*]\s+/
const ORDERED_RE = /^\d{1,3}[.)]\s+/
const MAX_HEADING_CHARS = 200

function isMathLine(line: RawLine, minRatio: number): boolean {
  const text = line.text.trim()
  if (!text || text.length > 200) return false
  let symbols = 0
  let nonSpace = 0
  for (const ch of text) {
    if (ch === " " || ch === "\t") continue
    nonSpace++
    if (MATH_SYMBOLS.has(ch)) symbols++
  }
  return symbols >= 2 && symbols / nonSpace >= minRatio
}

function isHeadingLine(line: RawLine, bodyMedian: number, ratio: number): boolean {
  const text = line.text.trim()
  if (!text || text.length > MAX_HEADING_CHARS) return false
  if (bodyMedian <= 0) return false
  const sizeRatio = line.size / bodyMedian
  return sizeRatio >= ratio && (line.bold || sizeRatio >= ratio * 1.2)
}

function isCodeLine(line: RawLine): boolean {
  const fragments = line.fragments
  if (fragments.length === 0) return false
  const indented = /^\s{2,}/.test(line.text)
  const mono = fragments.every((f) => f.monospace === true)
  return indented && mono
}

function tryBuildTable(rowGroups: RowGroup[], page: number): ImportItem | null {
  const columns = sharedStarts(rowGroups)
  if (columns.length < 2) return null

  const firstGroupBold = rowGroups[0].lines.some((l) => l.bold)
  const rows = rowGroups.map((g) => rowGroupCells(g, columns))
  const headers = firstGroupBold ? rows[0] : []
  const dataRows = firstGroupBold ? rows.slice(1) : rows
  if (headers.length === 0 && dataRows.length === 0) return null

  return {
    kind: "table",
    page,
    confidence: firstGroupBold ? "medium" : "low",
    engine: "text",
    y: rowGroups[0]?.lines[0]?.y ?? 0,
    headers,
    rows: dataRows,
  }
}

function chunkByGaps(lines: RawLine[], gapFactor: number): RawLine[][] {
  if (lines.length === 0) return []
  const gaps = lines.slice(1).map((l, i) => l.y - lines[i].y).filter((g) => g > 0)
  const medianGap = median(gaps)
  const chunks: RawLine[][] = []
  let current = [lines[0]]
  for (let i = 1; i < lines.length; i++) {
    const gap = lines[i].y - lines[i - 1].y
    if (medianGap > 0 && gap > medianGap * gapFactor) {
      chunks.push(current)
      current = []
    }
    current.push(lines[i])
  }
  chunks.push(current)
  return chunks
}

function joinLines(lines: RawLine[]): string {
  let result = ""
  for (const line of lines) {
    const text = line.text.trim()
    if (!text) continue
    if (!result) {
      result = text
      continue
    }
    // PDF text extraction commonly preserves a visual line-break inside a
    // hyphenated word. Repair only an unambiguous letter/number continuation;
    // prose with an intentional terminal hyphen remains untouched otherwise.
    if (/[\p{L}\p{N}]-$/u.test(result) && /^[\p{L}\p{N}]/u.test(text)) {
      result = result.slice(0, -1) + text
    } else {
      result += ` ${text}`
    }
  }
  return result
}

export function classifyPage(lines: RawLine[], page: number, options?: ClassifyOptions): ImportItem[] {
  const headingRatio = options?.headingRatio ?? DEFAULT_HEADING_RATIO
  const paragraphGapFactor = options?.paragraphGapFactor ?? DEFAULT_PARAGRAPH_GAP_FACTOR
  const mathSymbolRatio = options?.mathSymbolRatio ?? DEFAULT_MATH_SYMBOL_RATIO
  const minCodeLines = options?.minCodeLines ?? DEFAULT_MIN_CODE_LINES

  // Body size estimate: take the raw median, then exclude anything clearly
  // above it (headings) and re-median — a page full of headings must not
  // drag the body size up.
  const roughSizes = lines
    .filter((l) => !BULLET_RE.test(l.text) && !ORDERED_RE.test(l.text))
    .map((l) => l.size)
  const roughMedian = median(roughSizes)
  const bodySizes = roughSizes.filter((s) => roughMedian <= 0 || s <= roughMedian * 1.15)
  const bodyMedian = median(bodySizes)

  // Median gap between consecutive lines; paragraph breaks are gaps well
  // above this, and list continuation lines sit within it.
  const gaps = lines.slice(1).map((l, idx) => l.y - lines[idx].y).filter((g) => g > 0)
  const medianGap = median(gaps)

  const items: ImportItem[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]

    // Math: merge consecutive math lines into one equation.
    if (isMathLine(line, mathSymbolRatio)) {
      const run: RawLine[] = [line]
      let j = i + 1
      while (j < lines.length && isMathLine(lines[j], mathSymbolRatio)) {
        run.push(lines[j])
        j++
      }
      items.push({
        kind: "math",
        page,
        confidence: "low",
        engine: "text",
        y: run[0].y,
        expression: joinLines(run),
        display: true,
      })
      i = j
      continue
    }

    // Lists: a bullet or numbered marker opens a list; continuation lines
    // (not a new marker, heading, math, code, or a paragraph gap) attach to
    // the last item.
    if (BULLET_RE.test(line.text) || ORDERED_RE.test(line.text)) {
      const ordered = ORDERED_RE.test(line.text)
      const listY = line.y
      const listItems: string[] = []
      let j = i
      while (j < lines.length) {
        const current = lines[j]
        const isMarker = BULLET_RE.test(current.text) || ORDERED_RE.test(current.text)
        if (isMarker) {
          if (ORDERED_RE.test(current.text) !== ordered) break
          const text = current.text.replace(ordered ? ORDERED_RE : BULLET_RE, "").trim()
          listItems.push(text)
          j++
          continue
        }
        if (
          isHeadingLine(current, bodyMedian, headingRatio)
          || isMathLine(current, mathSymbolRatio)
          || isCodeLine(current)
        ) break
        const gap = current.y - lines[j - 1].y
        const isContinuation = medianGap <= 0 || gap <= medianGap * paragraphGapFactor
        if (!isContinuation || listItems.length === 0) break
        listItems[listItems.length - 1] += " " + current.text.trim()
        j++
      }
      if (listItems.length > 0) {
        const firstMarker = lines[i]?.text.match(/^(\d{1,3})[.)]\s+/)
        items.push({
          kind: "list",
          page,
          confidence: "high",
          engine: "text",
          y: listY,
          ordered,
          ...(ordered && firstMarker ? { start: Number(firstMarker[1]) } : {}),
          items: listItems,
        })
      }
      i = j
      continue
    }

    // Headings.
    if (isHeadingLine(line, bodyMedian, headingRatio)) {
      const ratio = line.size / bodyMedian
      const level = ratio >= 2 ? 1 : ratio >= 1.45 ? 2 : 3
      items.push({
        kind: "heading",
        page,
        confidence: "high",
        engine: "text",
        y: line.y,
        level,
        text: line.text.trim(),
      })
      i++
      continue
    }

    // Code: an indented, monospace run.
    if (isCodeLine(line) && i + minCodeLines - 1 < lines.length) {
      const run: RawLine[] = [line]
      let j = i + 1
      while (j < lines.length && isCodeLine(lines[j])) {
        run.push(lines[j])
        j++
      }
      if (run.length >= minCodeLines) {
        items.push({
          kind: "code",
          page,
          confidence: "medium",
          engine: "text",
          y: run[0].y,
          code: run.map((l) => l.text).join("\n"),
        })
        i = j
        continue
      }
    }

    // Ordinary lines: group into paragraphs, then look for aligned tables
    // within each paragraph chunk.
    const run: RawLine[] = []
    let j = i
    while (
      j < lines.length
      && !isMathLine(lines[j], mathSymbolRatio)
      && !BULLET_RE.test(lines[j].text)
      && !ORDERED_RE.test(lines[j].text)
      && !isHeadingLine(lines[j], bodyMedian, headingRatio)
      && !isCodeLine(lines[j])
    ) {
      run.push(lines[j])
      j++
    }
    if (run.length === 0) {
      i++
      continue
    }

    const chunks = chunkByGaps(run, paragraphGapFactor)
    for (const chunk of chunks) {
      const rowGroups = groupRows(chunk)
      const tableGroupSet = new Set(findTableRowGroups(rowGroups))

      let currentTable: RowGroup[] = []
      const flushTable = (): void => {
        if (currentTable.length === 0) return
        const table = tryBuildTable(currentTable, page)
        if (table) items.push(table)
        currentTable = []
      }

      const pendingProse: RawLine[] = []
      const flushProse = (): void => {
        if (pendingProse.length === 0) return
        const text = joinLines(pendingProse)
        if (text) {
          items.push({
            kind: "paragraph",
            page,
            confidence: "high",
            engine: "text",
            y: pendingProse[0].y,
            text,
          })
        }
        pendingProse.length = 0
      }

      for (const group of rowGroups) {
        if (tableGroupSet.has(group)) {
          flushProse()
          currentTable.push(group)
        } else {
          flushTable()
          pendingProse.push(...group.lines)
        }
      }
      flushTable()
      flushProse()
    }
    i = j
  }

  return items
}
