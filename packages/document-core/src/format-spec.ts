import type { Diagnostic } from "@underleaf/contracts/agent/results"
import type { FormatSpec } from "@underleaf/contracts/format-spec"
import { PAGE_MARGIN_MM } from "./publishing-templates"
import { buildReferenceIndex, referenceIssues } from "./references"
import { parseFrontMatter } from "./front-matter"
import { resolveTheme } from "./theme"

/**
 * Pure format-spec evaluator: `(document, spec, options) -> report`. It reads
 * the publishing settings and the content and never renders. Rules that need a
 * rendered page (page count, layout overflow) use `options.measured`; without
 * it they are reported as `format-rule-skipped`, never as passing.
 *
 * Every violation is a `Diagnostic` with a `format-*` code (integrity rules
 * keep the existing `reference-*`, `citation-*` and `layout-overflow-*` codes).
 * Messages name the rule, the expected value and the actual value; `path`
 * holds the top-level block ID where one applies.
 */

export interface MeasuredLayout {
  pageCount: number
  /** `layout-overflow-*` diagnostics from the print render. */
  diagnostics: readonly Diagnostic[]
}

export interface FormatCheckOptions {
  /** The print render's measurements; absent when nothing was rendered. */
  measured?: MeasuredLayout
  /** Why `measured` is absent, shown in the skipped diagnostics. */
  skipReason?: string
  /** Catalog font id for a stored font value; `undefined` for the document default. */
  resolveFontId?: (value: string | undefined) => string | undefined
}

export interface FormatReport {
  specId: string
  /** No error-level diagnostics. (Not named `ok`: tool transports read `ok: false` as a failed call.) */
  clean: boolean
  /** Every rule in the spec was evaluated; false when any was skipped. */
  complete: boolean
  /** Rules that could not be evaluated, such as `length.maxPages`. */
  skipped: string[]
  diagnostics: Diagnostic[]
}

export interface FormatCheckDocument {
  content: unknown
  publishing: unknown
}

/** The default body font (not part of the catalog); used when a document sets none. */
export const DEFAULT_BODY_FONT_ID = "latin-modern-roman"
/** `line height = LINE_HEIGHT_BASE + publishing.lineSpacing`, as the print stylesheet computes it. */
const LINE_HEIGHT_BASE = 0.8
const DEFAULT_LINE_SPACING = 0.65
const FIGURE_TYPES = new Set(["img", "mermaid", "drawing", "barchart", "plot", "terminal"])
const DESCRIPTIONS = { title: "a title", authors: "at least one author", abstract: "an abstract", keywords: "keywords" } as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function plainText(node: unknown): string {
  if (typeof node === "string") return node
  if (Array.isArray(node)) return node.map(plainText).join("")
  if (!isRecord(node)) return ""
  if (typeof node.text === "string") return node.text
  return Array.isArray(node.children) ? node.children.map(plainText).join("") : ""
}

function countWords(text: string): number {
  return text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length
}

/** Whether a caption renders to anything (text, or an inline node such as math). */
function hasCaption(value: unknown): boolean {
  if (typeof value === "string") return value.trim() !== ""
  if (Array.isArray(value)) return value.some((item) => isRecord(item) && (typeof item.text === "string" ? item.text.trim() !== "" : hasCaption(item.children) || typeof item.type === "string"))
  if (isRecord(value)) return hasCaption(value.children)
  return false
}

function bodyWords(content: unknown): number {
  if (!Array.isArray(content)) return 0
  let words = 0
  for (const node of content) {
    if (isRecord(node) && (node.type === "bibliography" || node.type === "code_block")) continue
    words += countWords(plainText(node))
  }
  return words
}

function headingTexts(content: unknown): string[] {
  const found: string[] = []
  const visit = (node: unknown): void => {
    if (!isRecord(node)) return
    if (typeof node.type === "string" && /^h[1-6]$/.test(node.type)) found.push(normalizeHeading(plainText(node)))
    if (Array.isArray(node.children)) node.children.forEach(visit)
  }
  if (Array.isArray(content)) content.forEach(visit)
  return found
}

function normalizeHeading(text: string): string {
  return text.trim().replace(/^\d+(?:\.\d+)*\.?\s+/, "").replace(/\s+/g, " ").toLowerCase()
}

/** Figures and tables without a caption, with the top-level block each sits in. */
function uncaptioned(content: unknown): { blockId?: string; kind: string }[] {
  const found: { blockId?: string; kind: string }[] = []
  const visit = (node: unknown, topId: string | undefined): void => {
    if (!isRecord(node)) return
    if (typeof node.type === "string" && (FIGURE_TYPES.has(node.type) || node.type === "table") && !hasCaption(node.caption)) {
      found.push({ ...(topId ? { blockId: topId } : {}), kind: node.type === "table" ? "table" : "figure" })
    }
    if (Array.isArray(node.children)) for (const child of node.children) visit(child, topId)
  }
  if (Array.isArray(content)) for (const node of content) visit(node, isRecord(node) && typeof node.id === "string" ? node.id : undefined)
  return found
}

function bibliographyStyle(content: unknown, bibliographyId: string): string {
  const node = Array.isArray(content) ? content.find((item) => isRecord(item) && item.id === bibliographyId) : undefined
  return isRecord(node) && typeof node.style === "string" ? node.style : "ieee"
}

function rangeProblem(value: number, range: { min?: number | undefined; max?: number | undefined }): string | undefined {
  if (range.min !== undefined && value < range.min) return range.max === undefined ? `at least ${range.min}` : `between ${range.min} and ${range.max}`
  if (range.max !== undefined && value > range.max) return range.min === undefined ? `at most ${range.max}` : `between ${range.min} and ${range.max}`
  return undefined
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

export function evaluateFormatSpec(document: FormatCheckDocument, spec: FormatSpec, options: FormatCheckOptions = {}): FormatReport {
  const publishing = isRecord(document.publishing) ? document.publishing : {}
  const { content } = document
  const diagnostics: Diagnostic[] = []
  const skipped: string[] = []
  const fail = (code: string, message: string, blockId?: string): void => {
    diagnostics.push({ code, severity: "error", message, ...(blockId ? { path: [blockId] } : {}) })
  }
  const skip = (rule: string): void => {
    skipped.push(rule)
    diagnostics.push({ code: "format-rule-skipped", severity: "info", message: `Rule ${rule} was not checked: ${options.skipReason ?? "the document was not rendered"}. Run the check with rendering enabled.` })
  }

  const { page, type, length, structure, integrity } = spec
  if (page?.sizes) {
    const size = typeof publishing.paperSize === "string" ? publishing.paperSize : "a4"
    if (!page.sizes.includes(size)) fail("format-page-size", `Rule page.sizes: the paper size must be one of ${page.sizes.join(", ")}; it is ${size}. Set publishing.paperSize.`)
  }
  if (page?.margin) {
    const preset = publishing.margin === "compact" || publishing.margin === "wide" ? publishing.margin : "normal"
    const actual = PAGE_MARGIN_MM[preset]
    const { minMm, exactMm } = page.margin
    if (exactMm !== undefined && actual !== exactMm) fail("format-page-margin", `Rule page.margin: margins must be exactly ${exactMm} mm; they are ${actual} mm (publishing.margin "${preset}"; presets are compact 15, normal 25, wide 35 mm).`)
    else if (minMm !== undefined && actual < minMm) fail("format-page-margin", `Rule page.margin: margins must be at least ${minMm} mm; they are ${actual} mm (publishing.margin "${preset}"; presets are compact 15, normal 25, wide 35 mm).`)
  }
  if (page?.columns !== undefined) {
    const columns = publishing.columns === 2 ? 2 : 1
    if (columns !== page.columns) fail("format-page-columns", `Rule page.columns: the body must have ${page.columns} column${page.columns === 1 ? "" : "s"}; it has ${columns}. Set publishing.columns.`)
  }

  if (type?.fonts) {
    const stored = resolveTheme(publishing).bodyFamily
    const actual = (options.resolveFontId ? options.resolveFontId(stored) : stored.trim().toLowerCase().replace(/\s+/g, "-")) ?? DEFAULT_BODY_FONT_ID
    if (!type.fonts.includes(actual)) fail("format-type-font", `Rule type.fonts: the body font must be one of ${type.fonts.join(", ")}; it is ${actual}. Set publishing.style.bodyFont.`)
  }
  if (type?.fontSizePt) {
    const size = typeof publishing.fontSize === "number" ? publishing.fontSize : 11
    const wanted = rangeProblem(size, type.fontSizePt)
    if (wanted) fail("format-type-font-size", `Rule type.fontSizePt: the body font size must be ${wanted} pt; it is ${size} pt. Set publishing.fontSize.`)
  }
  if (type?.lineHeight) {
    const spacing = typeof publishing.lineSpacing === "number" ? publishing.lineSpacing : DEFAULT_LINE_SPACING
    const height = round(LINE_HEIGHT_BASE + spacing)
    const wanted = rangeProblem(height, type.lineHeight)
    if (wanted) fail("format-type-line-height", `Rule type.lineHeight: line height must be ${wanted} times the font size; it is ${height} (publishing.lineSpacing ${spacing}; line height = 0.8 + lineSpacing).`)
  }

  const frontMatter = parseFrontMatter(publishing.frontMatter)
  if (length?.maxAbstractWords !== undefined) {
    const words = countWords(frontMatter?.abstract ?? "")
    if (words > length.maxAbstractWords) fail("format-length-abstract", `Rule length.maxAbstractWords: the abstract may have at most ${length.maxAbstractWords} words; it has ${words}. Shorten publishing.frontMatter.abstract.`)
  }
  if (length?.maxWords !== undefined) {
    const words = bodyWords(content)
    if (words > length.maxWords) fail("format-length-words", `Rule length.maxWords: the body may have at most ${length.maxWords} words; it has ${words} (bibliography, code and front matter not counted).`)
  }
  if (length?.maxPages !== undefined) {
    if (!options.measured) skip("length.maxPages")
    else if (options.measured.pageCount > length.maxPages) fail("format-length-pages", `Rule length.maxPages: the document may have at most ${length.maxPages} pages; it has ${options.measured.pageCount}.`)
  }

  for (const field of structure?.frontMatter ?? []) {
    const present = field === "authors" ? (frontMatter?.authors?.length ?? 0) > 0
      : field === "keywords" ? (frontMatter?.keywords?.length ?? 0) > 0
        : (frontMatter?.[field]?.trim() ?? "") !== ""
    if (!present) fail("format-structure-front-matter", `Rule structure.frontMatter: the document needs ${DESCRIPTIONS[field]}; publishing.frontMatter.${field} is empty. Set it with updatePublishing.`)
  }
  if (structure?.headings?.length) {
    const present = new Set(headingTexts(content))
    for (const heading of structure.headings) {
      if (!present.has(normalizeHeading(heading))) fail("format-structure-heading", `Rule structure.headings: a heading "${heading}" is required (case-insensitive); the document has none.`)
    }
  }
  const index = buildReferenceIndex(content)
  if (structure?.bibliography !== undefined) {
    if (structure.bibliography && !index.bibliographyId) fail("format-structure-bibliography", "Rule structure.bibliography: the document needs a bibliography block; it has none.")
    if (!structure.bibliography && index.bibliographyId) fail("format-structure-bibliography", "Rule structure.bibliography: this format has no bibliography; remove the bibliography block.", index.bibliographyId)
  }
  if (structure?.citationStyle !== undefined) {
    if (!index.bibliographyId) fail("format-structure-citation-style", `Rule structure.citationStyle: the bibliography style must be ${structure.citationStyle}; the document has no bibliography.`)
    else {
      const style = bibliographyStyle(content, index.bibliographyId)
      if (style !== structure.citationStyle) fail("format-structure-citation-style", `Rule structure.citationStyle: the bibliography style must be ${structure.citationStyle}; it is ${style}.`, index.bibliographyId)
    }
  }

  if (integrity?.noUnresolvedReferences) {
    for (const issue of referenceIssues(content)) {
      if (issue.severity === "error") diagnostics.push({ code: issue.code, severity: "error", message: issue.message, ...(issue.blockId ? { path: [issue.blockId] } : {}) })
    }
  }
  if (integrity?.captions) {
    for (const item of uncaptioned(content)) fail("format-caption-missing", `Rule integrity.captions: every figure and table needs a caption; this ${item.kind} has none.`, item.blockId)
  }
  if (integrity?.noLayoutOverflow) {
    if (!options.measured) skip("integrity.noLayoutOverflow")
    else for (const item of options.measured.diagnostics) if (item.code.startsWith("layout-overflow-")) diagnostics.push({ ...item, severity: "error" })
  }

  return {
    specId: spec.id,
    clean: !diagnostics.some((item) => item.severity === "error"),
    complete: skipped.length === 0,
    skipped,
    diagnostics,
  }
}
