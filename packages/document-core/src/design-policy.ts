import { canonicalJson } from "./digest"
import type { NativeDocumentState } from "./operations"
import { CURRENT_THEME_IDS } from "./theme"

/**
 * Design guardrails for agent writes. Agents choose structure (blocks, block
 * kinds, chart types, callout variants) and the document theme; they do not
 * hand-style runs or blocks. Look comes from `publishing.theme` and
 * `publishing.style`, so an agent can't produce a doc that clashes with its
 * own theme, and a person's restyle applies everywhere.
 *
 * `enforceAgentDesignPolicy` strips hand styling an agent write added (styling
 * a person already applied to that block is kept) and returns one warning per
 * block, so the agent learns the rule from the write instead of a retry.
 * `designIssues` is the advisory lint shown by writes, `check` and renders.
 */

/** Palette tokens agents may use for chart colors; they resolve to the theme palette. */
export const CHART_COLOR_TOKENS = ["series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "accent", "neutral"] as const
const CHART_TOKEN_SET: ReadonlySet<string> = new Set(CHART_COLOR_TOKENS)

export function isChartColorToken(value: unknown): boolean {
  return typeof value === "string" && CHART_TOKEN_SET.has(value.trim().toLowerCase())
}

/** Text marks that set a look instead of a meaning. Bold, italic, code, links and the like stay. */
export const AGENT_STRIPPED_MARKS = ["color", "backgroundColor", "fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight", "textShadow", "style", "className", "class"] as const
/** Block keys that set a look instead of a meaning. `align`, `width` and block kinds stay. */
export const AGENT_STRIPPED_ELEMENT_KEYS = [
  "fontFamily", "fontSize", "lineSpacing", "lineHeight", "fontWeight", "letterSpacing",
  "color", "textColor", "backgroundColor", "background", "borderColor",
  "style", "className", "class", "css", "html",
] as const
const MARK_KEYS: ReadonlySet<string> = new Set(AGENT_STRIPPED_MARKS)
const DIVIDER_COLOR_TOKENS: ReadonlySet<string> = new Set(["rule", "ink", "accent"])
const ELEMENT_KEYS: ReadonlySet<string> = new Set(AGENT_STRIPPED_ELEMENT_KEYS)

/** Body size and leading an agent may set through legacy publishing fields. */
export const AGENT_FONT_SIZE_RANGE = [9, 14] as const
export const AGENT_LINE_SPACING_RANGE = [1, 2] as const

/** Operation names an agent authors content with. Restores, templates and imports are left alone. */
export const AGENT_AUTHORING_OPERATIONS: ReadonlySet<string> = new Set([
  "insertMarkdown", "replaceWithMarkdown", "replaceText", "updatePublishing",
  "insertNodes", "replaceNode", "replaceElement", "setTextMarks", "setElementProperties",
  "setTableCellContent", "insertTableRow", "insertTableColumn", "setPublishing",
])

export const STYLE_HINT = `The theme sets the look: use updatePublishing with theme (${CURRENT_THEME_IDS.join(", ")}) or its accent and fonts (style) instead.`

export interface DesignDiagnostic {
  code: string
  severity: "error" | "warning" | "info"
  message: string
  path?: string[]
}

type Json = Record<string, unknown>
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)
const isElement = (value: unknown): value is Json & { children: unknown[] } => isRecord(value) && typeof value.type === "string" && Array.isArray(value.children)
const isLeaf = (value: unknown): value is Json & { text: string } => isRecord(value) && typeof value.text === "string" && !Array.isArray(value.children)

/** Every `key=value` style pair already present in a node, so edits keep what a person chose. */
function styleSignatures(node: unknown, into = new Set<string>()): Set<string> {
  if (!isRecord(node)) return into
  const keys = isElement(node) ? ELEMENT_KEYS : MARK_KEYS
  for (const key of keys) if (Object.hasOwn(node, key)) into.add(`${key}=${canonicalJson(node[key])}`)
  if (node.type === "mermaid" && node.theme !== undefined) into.add(`mermaid.theme=${canonicalJson(node.theme)}`)
  if (node.type === "barchart" && Array.isArray(node.datasets)) {
    for (const dataset of node.datasets) {
      if (!isRecord(dataset)) continue
      if (dataset.color !== undefined) into.add(`dataset.color=${canonicalJson(dataset.color)}`)
      if (Array.isArray(dataset.colors)) for (const color of dataset.colors) into.add(`dataset.color=${canonicalJson(color)}`)
    }
  }
  if (Array.isArray(node.children)) for (const child of node.children) styleSignatures(child, into)
  return into
}

/** Strip styling not in `kept` from a node tree, in place. Returns the dropped names. */
function stripStyling(node: unknown, kept: ReadonlySet<string>, dropped: Set<string>): void {
  if (!isRecord(node)) return
  const element = isElement(node)
  if (element || isLeaf(node)) {
    const keys = element ? ELEMENT_KEYS : MARK_KEYS
    for (const key of keys) {
      if (!Object.hasOwn(node, key) || kept.has(`${key}=${canonicalJson(node[key])}`)) continue
      // A bibliography's style is its citation style (ieee, apa), not hand styling.
      if (key === "style" && node.type === "bibliography" && typeof node.style === "string") continue
      // A divider's color is a theme token (the rule, text or accent color), not a hand-picked color.
      if (key === "color" && node.type === "hr" && DIVIDER_COLOR_TOKENS.has(String(node.color))) continue
      delete node[key]
      dropped.add(key)
    }
  }
  if (node.type === "mermaid" && node.theme !== undefined && !kept.has(`mermaid.theme=${canonicalJson(node.theme)}`)) {
    delete node.theme
    dropped.add("mermaid theme")
  }
  if (node.type === "barchart" && Array.isArray(node.datasets)) {
    const allowed = (color: unknown) => isChartColorToken(color) || kept.has(`dataset.color=${canonicalJson(color)}`)
    for (const dataset of node.datasets) {
      if (!isRecord(dataset)) continue
      if (dataset.color !== undefined && !allowed(dataset.color)) {
        delete dataset.color
        dropped.add("chart color")
      }
      if (Array.isArray(dataset.colors) && !dataset.colors.every(allowed)) {
        delete dataset.colors
        dropped.add("chart color")
      }
    }
  }
  if (Array.isArray(node.children)) for (const child of node.children) stripStyling(child, kept, dropped)
}

function isEmptyParagraph(node: unknown): boolean {
  return isElement(node) && node.type === "p" && node.children.every((child) => isLeaf(child) && child.text.trim() === "")
}

function clamp(value: unknown, [min, max]: readonly [number, number]): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined
  return Math.min(max, Math.max(min, value))
}

export interface DesignPolicyResult {
  state: NativeDocumentState
  diagnostics: DesignDiagnostic[]
}

/**
 * Apply the agent design policy to the blocks and publishing settings a write
 * changed. Unchanged blocks, and styling a block already had, are kept, so an
 * agent fixing a typo never wipes a person's colors.
 */
export function enforceAgentDesignPolicy(before: NativeDocumentState, after: NativeDocumentState): DesignPolicyResult {
  const diagnostics: DesignDiagnostic[] = []
  const previous = new Map<string, string>()
  const previousNodes = new Map<string, unknown>()
  for (const node of before.content) {
    if (isRecord(node) && typeof node.id === "string") {
      previous.set(node.id, canonicalJson(node))
      previousNodes.set(node.id, node)
    }
  }
  const changed = new Set<string>()
  let content = after.content.map((node) => {
    const id = isRecord(node) && typeof node.id === "string" ? node.id : undefined
    if (id && previous.get(id) === canonicalJson(node)) return node
    if (id) changed.add(id)
    const copy = structuredClone(node)
    const dropped = new Set<string>()
    stripStyling(copy, styleSignatures(id ? previousNodes.get(id) : undefined), dropped)
    if (dropped.size > 0) {
      diagnostics.push({
        code: "design-style-dropped",
        // Already handled: the write went through without the styling, so there is nothing to fix.
        severity: "info",
        message: `Dropped ${[...dropped].join(", ")}. ${STYLE_HINT}`,
        ...(id ? { path: [id] } : {}),
      })
    }
    return copy
  })

  // Agent-written spacer runs: blank paragraphs and repeated breaks do not make
  // space in a themed doc, they make holes. Keep the first, drop the rest.
  const collapsed: typeof content = []
  let removed = 0
  for (const node of content) {
    const last = collapsed[collapsed.length - 1]
    const id = isRecord(node) && typeof node.id === "string" ? node.id : undefined
    const isNew = id ? changed.has(id) : true
    const repeatsBreak = isElement(node) && isElement(last) && (node.type === "pagebreak" || node.type === "hr") && last.type === node.type
    if (isNew && last && ((isEmptyParagraph(node) && isEmptyParagraph(last)) || repeatsBreak)) {
      removed += 1
      continue
    }
    collapsed.push(node)
  }
  if (removed > 0 && collapsed.length > 0) {
    content = collapsed
    diagnostics.push({ code: "design-spacing-collapsed", severity: "info", message: `Removed ${removed} repeated blank paragraph or break block${removed === 1 ? "" : "s"}; the theme sets spacing.` })
  }

  let publishing = after.publishing
  if (canonicalJson(before.publishing) !== canonicalJson(after.publishing)) {
    const next: Json = { ...after.publishing }
    const notes: string[] = []
    for (const [key, range] of [["fontSize", AGENT_FONT_SIZE_RANGE], ["lineSpacing", AGENT_LINE_SPACING_RANGE]] as const) {
      if (next[key] === undefined || next[key] === before.publishing[key]) continue
      const value = clamp(next[key], range)
      if (value !== undefined && value !== next[key]) {
        notes.push(`${key} ${String(next[key])} → ${value}`)
        next[key] = value
      }
    }
    if (notes.length > 0) {
      publishing = next as NativeDocumentState["publishing"]
      diagnostics.push({ code: "design-publishing-clamped", severity: "warning", message: `Clamped ${notes.join(", ")} (body ${AGENT_FONT_SIZE_RANGE.join("–")} pt, line spacing ${AGENT_LINE_SPACING_RANGE.join("–")}).` })
    }
  }

  if (diagnostics.length === 0) return { state: after, diagnostics }
  return { state: { ...after, content, publishing }, diagnostics }
}

// ---------------------------------------------------------------------------
// Design lint
// ---------------------------------------------------------------------------

const HEADING_LEVEL: Readonly<Record<string, number>> = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 }
const LITERAL_HTML = /<\/?(?:span|div|p|br|font|b|i|u|strong|em|h[1-6]|table|tr|td|th|img|style|script|center|sup|sub|mark)\b[^>]*>/i
const LITERAL_DIRECTIVE = /(?:^|\n)\s*:::/
const MANUAL_NUMBER = /^\s*(?:(?:\d+\.)+\d*|\d{1,2}(?=\s+\p{Lu})|[IVXLC]+\.|[A-Z]\.)\s+\S/u
const EMOJI = /\p{Extended_Pictographic}/u

/** Plain text of a node, skipping code leaves (markup in code is fine). */
function plainText(node: unknown): string {
  if (isLeaf(node)) return node.code ? "" : node.text
  if (!isElement(node) || node.type === "code_block") return ""
  return node.children.map(plainText).join("")
}

function leafStats(node: unknown, stats = { total: 0, bold: 0 }): { total: number; bold: number } {
  if (isLeaf(node)) {
    const length = node.text.trim().length
    stats.total += length
    if (node.bold) stats.bold += length
  } else if (isElement(node)) {
    for (const child of node.children) leafStats(child, stats)
  }
  return stats
}

/** Lint thresholds; exported so the design guide quotes the same numbers. */
export const DESIGN_LIMITS = {
  headingCharacters: 100,
  paragraphCharacters: 1500,
  consecutiveCallouts: 1,
  calloutShare: 0.25,
  chartSeries: 6,
  pieSlices: 7,
  barLabels: 24,
  tableColumns: 8,
  drawingColors: 4,
} as const

/**
 * Advisory design problems in document order, each scoped to a top-level
 * block: heading structure, walls of text, shouting, literal markup, callout
 * and chart overload. Nothing here blocks a write.
 */
function nestedHeadingLevels(node: Json): number[] {
  const levels: number[] = []
  const visit = (children: unknown) => {
    if (!Array.isArray(children)) return
    for (const child of children) {
      if (!isElement(child)) continue
      const level = HEADING_LEVEL[child.type as string]
      if (level) levels.push(level)
      else visit(child.children)
    }
  }
  visit(node.children)
  return levels
}

export function designIssues(content: unknown, publishing?: unknown): DesignDiagnostic[] {
  if (!Array.isArray(content)) return []
  const issues: DesignDiagnostic[] = []
  const numbered = isRecord(publishing) && typeof publishing.headingNumbering === "string"
  const add = (node: Json, code: string, message: string, severity: DesignDiagnostic["severity"] = "warning") => {
    issues.push({ code, severity, message, ...(typeof node.id === "string" ? { path: [node.id] } : {}) })
  }
  let lastLevel = 0
  let calloutRun = 0
  let callouts = 0
  let blankRun = 0
  const blocks = content.filter(isElement)
  blocks.forEach((node, index) => {
    const type = node.type as string
    const text = plainText(node)
    const level = HEADING_LEVEL[type]
    if (level) {
      const trimmed = text.trim()
      if (!trimmed) add(node, "design-empty-heading", "Empty heading. Give it text or remove it.")
      if (lastLevel > 0 && level > lastLevel + 1) add(node, "design-heading-skip", `h${level} follows h${lastLevel}; use h${lastLevel + 1} so the outline stays even.`)
      if (trimmed.length > DESIGN_LIMITS.headingCharacters) add(node, "design-heading-long", `Heading is ${trimmed.length} characters; keep headings under ${DESIGN_LIMITS.headingCharacters} and move detail into a paragraph.`)
      if (numbered && MANUAL_NUMBER.test(trimmed)) add(node, "design-manual-numbering", "Heading starts with a hand-typed number but heading numbering is on; remove the number.")
      if (EMOJI.test(trimmed)) add(node, "design-heading-emoji", "Emoji in a heading; polished documents leave them out.", "info")
      const next = blocks[index + 1]
      const nextLevel = next ? HEADING_LEVEL[next.type as string] : undefined
      if (trimmed && (!next || (nextLevel !== undefined && nextLevel <= level))) add(node, "design-empty-section", "Heading has no content under it.")
      if (next?.type === "toc" && /^(table of )?contents$/i.test(trimmed)) add(node, "design-toc-heading", "The table of contents prints its own title, so this heading shows twice and is listed (and numbered) in the contents; remove it.")
      lastLevel = level
    }
    if (type === "column_group") {
      // Headings in columns are numbered with the document's, so a level skip there prints "3.0.1".
      const nested = nestedHeadingLevels(node)
      const skipped = lastLevel > 0 ? nested.find((nestedLevel) => nestedLevel > lastLevel + 1) : undefined
      if (skipped !== undefined) add(node, "design-heading-skip", `A column holds an h${skipped} under an h${lastLevel}, so it is numbered as if a level were missing; use h${lastLevel + 1}, or bold text for a column label.`)
    }
    if (type === "p") {
      const trimmed = text.trim()
      if (!trimmed && node.children.every(isLeaf)) {
        blankRun += 1
        if (blankRun === 2) add(node, "design-blank-run", "Several blank paragraphs in a row; remove them, the theme sets spacing.")
      } else blankRun = 0
      if (trimmed.length > DESIGN_LIMITS.paragraphCharacters) add(node, "design-wall-of-text", `Paragraph is ${trimmed.length} characters; split it, or use a list or table.`)
      const letters = trimmed.replace(/[^A-Za-z]/g, "")
      if (letters.length >= 40 && letters === letters.toUpperCase()) add(node, "design-all-caps", "Paragraph is all capitals; use normal case, and a heading or callout for emphasis.")
      const stats = leafStats(node)
      if (stats.total >= 80 && stats.bold / stats.total > 0.8) add(node, "design-bold-paragraph", "Whole paragraph is bold; bold a few key words, or make it a heading or callout.")
    } else blankRun = 0
    if (type !== "code_block" && (LITERAL_HTML.test(text) || LITERAL_DIRECTIVE.test(text))) {
      add(node, "design-literal-markup", "Text contains literal HTML or ::: markup, which prints as-is. Use Underleaf Markdown blocks and the theme instead.", "error")
    }
    if (type === "callout") {
      calloutRun += 1
      callouts += 1
      if (calloutRun === DESIGN_LIMITS.consecutiveCallouts + 1) add(node, "design-callout-stack", "Callouts back to back; merge them or turn some into paragraphs.")
    } else calloutRun = 0
    if (type === "barchart") {
      const datasets = Array.isArray(node.datasets) ? node.datasets : []
      const labels = Array.isArray(node.labels) ? node.labels : []
      const pie = node.chartType === "pie" || node.chartType === "donut"
      if (pie && labels.length > DESIGN_LIMITS.pieSlices) add(node, "design-chart-overload", `Pie with ${labels.length} slices; keep ${DESIGN_LIMITS.pieSlices} or fewer (group the rest as "Other") or use a bar chart.`)
      if (!pie && datasets.length > DESIGN_LIMITS.chartSeries) add(node, "design-chart-overload", `Chart has ${datasets.length} series; keep ${DESIGN_LIMITS.chartSeries} or fewer, or split it.`)
      if (!pie && node.chartType !== "line" && node.chartType !== "area" && node.chartType !== "scatter" && labels.length > DESIGN_LIMITS.barLabels) add(node, "design-chart-overload", `Bar chart has ${labels.length} categories; use a line chart or keep ${DESIGN_LIMITS.barLabels} or fewer.`)
    }
    if (type === "table") {
      const firstRow = node.children.find(isElement)
      const columns = firstRow ? firstRow.children.filter(isElement).length : 0
      if (columns > DESIGN_LIMITS.tableColumns) add(node, "design-table-wide", `Table has ${columns} columns and won't fit the page; keep ${DESIGN_LIMITS.tableColumns} or fewer or split it.`)
    }
    if (type === "drawing" && Array.isArray(node.shapes)) {
      const colors = new Set<string>()
      for (const shape of node.shapes) {
        if (!isRecord(shape)) continue
        for (const key of ["color", "fill"]) if (typeof shape[key] === "string") colors.add(String(shape[key]).toLowerCase())
      }
      if (colors.size > DESIGN_LIMITS.drawingColors) add(node, "design-drawing-colors", `Drawing uses ${colors.size} colors; ${DESIGN_LIMITS.drawingColors} or fewer reads cleaner.`)
    }
  })
  if (callouts > 4 && callouts / Math.max(1, blocks.length) > DESIGN_LIMITS.calloutShare) {
    issues.push({ code: "design-callout-overuse", severity: "warning", message: `${callouts} of ${blocks.length} blocks are callouts; keep callouts for the few things readers must not miss.` })
  }
  return issues
}
