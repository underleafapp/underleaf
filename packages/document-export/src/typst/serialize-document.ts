import type { Value, TElement } from "platejs"
import { isNodeRecord } from "../node-utils"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "../fonts"
import { renderCover } from "./cover-styles"
import { parseFrontMatter } from "@underleaf/document-core/front-matter"
import { renderFrontMatter, withFrontMatterDefaults } from "./front-matter"
import { applyBlockFont } from "./settings"
import { buildVariableContext, resolveBlockData, resolveVariables } from "../variables"
import type { VariableDefinition } from "@underleaf/document-core/schema"
import { buildReferenceIndex } from "@underleaf/document-core/references"
import { LAYOUT_PROBE_PREAMBLE } from "./layout-probes"
import { validationIssues } from "../validation"
import { EQUATION_REF_PREAMBLE } from "./render-references"
import { THEOREM_PREAMBLE } from "./render-theorem"
import { ENTRY_PREAMBLE } from "./render-entry"

type CoverPageConfig = {
  title?: string
  author?: string
  subject?: string
  college?: string
  registrationNumber?: string
  date?: string
  lines?: Array<{ label: string; value: string }>
  enabled?: boolean
  variant?: "centered" | "minimal" | "academic"
  fontFamily?: string
  [key: string]: unknown
}

/** PUBLISHING_SCHEMA preserves coverPage extras, so narrow its render fields before use. */
function normalizeCoverPageConfig(value: unknown): CoverPageConfig | undefined {
  if (!isNodeRecord(value)) return undefined
  const config: CoverPageConfig = {}
  for (const key of ["title", "author", "subject", "college", "registrationNumber", "date", "fontFamily"] as const) {
    if (typeof value[key] === "string") config[key] = value[key]
  }
  if (typeof value.enabled === "boolean") config.enabled = value.enabled
  if (value.variant === "centered" || value.variant === "minimal" || value.variant === "academic") config.variant = value.variant
  if (Array.isArray(value.lines)) {
    config.lines = value.lines.flatMap((line): Array<{ label: string; value: string }> => {
      if (!isNodeRecord(line) || typeof line.label !== "string" || typeof line.value !== "string") return []
      return [{ label: line.label, value: line.value }]
    })
  }
  return config
}
import { isListNode, renderNode, serializeBlockChildren, serializeListRun, typstRenderServices } from "./serialize-node"
import type { SourceMapEntry, TypstDiagnostic, TypstHeadingNumbering, TypstRenderContext, TypstSerializeOptions } from "./types"
import { typstWriter } from "./typst-writer"

/** Thesis style: each chapter (h1) starts a new page, set off by space above. */
const CHAPTER_BREAK_RULE = `#show heading.where(level: 1): it => { pagebreak(weak: true); v(1.5em); text(size: 1.5em, it); v(0.8em) }`

export const COVER_SOURCE_ID = "__cover__"

function paperSizeValue(size?: string): string {
  const valid: Record<string, string> = {
    a4: '"a4"',
    "us-letter": '"us-letter"',
    legal: '"legal"',
    a3: '"a3"',
    a5: '"a5"',
    b5: '"b5"',
  }
  return valid[size || "a4"] || '"a4"'
}

function pageMarginStr(margin?: "compact" | "normal" | "wide"): string {
  if (margin === "compact") return "(top: 1.5cm, bottom: 1.5cm, left: 1.5cm, right: 1.5cm)"
  if (margin === "wide") return "(top: 3.5cm, bottom: 3.5cm, left: 3.5cm, right: 3.5cm)"
  return "(top: 2.5cm, bottom: 2.5cm, left: 2.5cm, right: 2.5cm)"
}

function headingNumberingValue(value?: TypstHeadingNumbering): string {
  const valid: Record<TypstHeadingNumbering, string> = {
    "1": '"1"', "1.1": '"1.1"', "1.1.1": '"1.1.1"',
    I: '"I"', "I.1": '"I.1"', a: '"a"', "a.1": '"a.1"',
  }
  const pattern = value && valid[value]
  // Levels above the first heading are dropped, so an h2 with no h1 above it
  // numbers 1, not 0.1. document-core `formatHeadingNumber` mirrors this.
  return pattern ? `(..nums) => { let n = nums.pos(); while n.len() > 1 and n.first() == 0 { n = n.slice(1) }; numbering(${pattern}, ..n) }` : "none"
}

function renderPageSetup(title: string, options: TypstSerializeOptions): string {
  const pub = options.publishing || {}
  const pageNumbers = pub.pageNumbers !== false
  const pageNumberStart = typeof pub.pageNumberStart === "number" && Number.isFinite(pub.pageNumberStart) ? pub.pageNumberStart : 1
  const pageNumberOffset = typeof pub.pageNumberOffset === "number" && Number.isFinite(pub.pageNumberOffset) ? pub.pageNumberOffset : 0
  const header = pub.header === true
  const footer = pub.footer !== false
  const fontFamily = resolveFontFamily(pub.fontFamily) ?? DEFAULT_FONT_FAMILY
  const fontSize = typeof pub.fontSize === "number" && Number.isFinite(pub.fontSize) && pub.fontSize > 0 ? pub.fontSize : 11
  const lineSpacing = typeof pub.lineSpacing === "number" && Number.isFinite(pub.lineSpacing) && pub.lineSpacing > 0 ? pub.lineSpacing : 0.65
  const accentColor = typstWriter.color(pub.accentColor) ?? null

  const settings: string[] = [
    `#set page(`,
    `  paper: ${paperSizeValue(pub.paperSize)},`,
    `  margin: ${pageMarginStr(pub.margin)},`,
  ]

  if (header) {
    settings.push(`  header: align(left)[${typstWriter.text(title)}],`)
  } else {
    settings.push(`  header: none,`)
  }

  if (pageNumbers && footer) {
    settings.push(`  footer: context {`)
    settings.push(`    let p = counter(page).get().first()`)
    settings.push(`    if p >= ${pageNumberStart} {`)
    settings.push(`      align(center)[#(p - ${pageNumberStart} + 1 + ${pageNumberOffset})]`)
    settings.push(`    }`)
    settings.push(`  },`)
    settings.push(`  numbering: "1",`)
  } else {
    settings.push(`  footer: none,`)
    settings.push(`  numbering: none,`)
  }
  if (pub.columns === 2) settings.push(`  columns: 2,`)
  settings.push(`)`)
  if (pub.columns === 2) settings.push(`#set columns(gutter: 1.2em)`)
  if (pub.chapterBreaks === true) settings.push(CHAPTER_BREAK_RULE)

  settings.push(`#set text(font: "${typstWriter.string(fontFamily)}", size: ${fontSize}pt)`)
  settings.push(`#show math.equation: set text(font: ("New Computer Modern Math", "Latin Modern Math"))`)
  settings.push(`#set par(leading: ${lineSpacing}em)`)
  if (pub.justify === true) settings.push(`#set par(justify: true)`)
  settings.push(`#set heading(numbering: ${headingNumberingValue(pub.headingNumbering as TypstHeadingNumbering | undefined)})`)
  if (pub.equationNumbering !== false) settings.push(`#set math.equation(numbering: "(1)")`)
  // Academic convention: table captions sit above the table, figure captions below.
  settings.push(`#show figure.where(kind: table): set figure.caption(position: top)`)
  settings.push(EQUATION_REF_PREAMBLE)
  settings.push(THEOREM_PREAMBLE)
  settings.push(ENTRY_PREAMBLE)
  settings.push(LAYOUT_PROBE_PREAMBLE)

  if (accentColor && accentColor !== "#000000") {
    settings.push(`#show heading: set text(fill: rgb("${accentColor}"))`)
    settings.push(`#show link: set text(fill: rgb("${accentColor}"))`)
    settings.push(`#set table(stroke: 0.5pt + rgb("${accentColor}"))`)
  } else {
    settings.push(`#show link: set text(fill: rgb("#1d4ed8"))`)
  }

  settings.push(``)
  settings.push(`#show raw.where(block: true): it => {`)
  settings.push(`  set block(fill: luma(242), inset: 8pt, stroke: 0.5pt + luma(204), radius: 4pt)`)
  settings.push(`  set text(size: 9pt)`)
  settings.push(`  it`)
  settings.push(`}`)

  return settings.join("\n")
}

export interface SerializeDocumentResult {
  source: string
  sourceMap: SourceMapEntry[]
  diagnostics: TypstDiagnostic[]
}

function collectFootnoteNodes(value: unknown): Array<TElement> {
  const definitions: TElement[] = []
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    const record = node as Record<string, unknown>
    if (record.type === "footnoteDefinition") definitions.push(record as TElement)
    if (Array.isArray(record.children)) record.children.forEach(visit)
  }
  visit(value)
  return definitions
}

/**
 * Plate Value → Typst document source.
 *
 * Serializes the canonical Plate value directly into a formatted Typst
 * document with page setup, cover page, and source map entries mapped to
 * stable node IDs (node.id).
 */
export function plateToTypst(
  value: Value,
  options: TypstSerializeOptions = {},
): SerializeDocumentResult {
  const variables: VariableDefinition[] = options.variables ?? []
  const publishing = options.publishing
  const frontMatter = parseFrontMatter(publishing?.frontMatter)
  const coverConfig = withFrontMatterDefaults(normalizeCoverPageConfig(publishing?.coverPage), frontMatter)
  const context = buildVariableContext(coverConfig ?? null, variables)

  const rawTitle = options.title || "Untitled document"
  const resolvedTitle = resolveVariables(rawTitle, context)

  const renderContext: TypstRenderContext = {
    options,
    // Keep the built-ins ahead of user variables to match resolveVariables'
    // precedence, while retaining the original user list for compatibility.
    variables: [
      { key: "currentDate", value: context.builtIn.currentDate },
      { key: "currentYear", value: context.builtIn.currentYear },
      { key: "currentMonth", value: context.builtIn.currentMonth },
      { key: "currentDay", value: context.builtIn.currentDay },
      ...variables,
    ],
    diagnostics: [],
    footnotes: new Map(),
    footnoteLabels: new Map(),
    assets: options.assets ?? new Map(),
    variableContext: context,
    services: typstRenderServices,
    references: buildReferenceIndex(value),
  }
  for (const issue of validationIssues(value, publishing)) {
    renderContext.diagnostics.push({ code: issue.code, severity: issue.severity, phase: "validation", message: issue.message, ...(issue.blockId ? { blockId: issue.blockId } : {}) })
  }

  const definitions = collectFootnoteNodes(value)
  const acceptedDefinitions = new Set<TElement>()
  for (const definition of definitions) {
    const identifier = typeof definition.identifier === "string" ? definition.identifier.trim() : ""
    if (!identifier) {
      renderContext.diagnostics.push({ severity: "warning", message: "Footnote definition without an identifier was ignored." })
      continue
    }
    if (renderContext.footnotes.has(identifier)) {
      renderContext.diagnostics.push({ severity: "warning", message: `Duplicate footnote definition ${identifier}; the first definition was used.` })
      continue
    }
    renderContext.footnotes.set(identifier, "")
    acceptedDefinitions.add(definition)
  }
  for (const definition of definitions) {
    const identifier = typeof definition.identifier === "string" ? definition.identifier.trim() : ""
    if (identifier && acceptedDefinitions.has(definition)) {
      renderContext.footnotes.set(identifier, serializeBlockChildren(definition, renderContext))
    }
  }

function renderCoverPageSetup(pub: NonNullable<TypstSerializeOptions["publishing"]>): string {
  return [
    `#set page(`,
    `  paper: ${paperSizeValue(pub.paperSize)},`,
    `  margin: ${pageMarginStr(pub.margin)},`,
    `  header: none,`,
    `  footer: none,`,
    `  numbering: none,`,
    `)`,
  ].join("\n")
}

  const parts: string[] = []
  const partBlockIds: string[][] = []

  // Document Cover Page if enabled
  if (coverConfig?.enabled && publishing) {
    const resolvedCover = resolveBlockData(coverConfig, context)
    const rawCover = renderCover(resolvedCover, resolvedCover.variant)
    if (rawCover) {
      const coverSetup = renderCoverPageSetup(publishing)
      const coverOut = `${coverSetup}\n${applyBlockFont(rawCover, resolvedCover.fontFamily)}\n#counter(page).update(1)`
      partBlockIds.push([COVER_SOURCE_ID])
      parts.push(coverOut)
    }
  }

  parts.push(renderPageSetup(resolvedTitle, options))
  partBlockIds.push([])

  const frontMatterSource = renderFrontMatter(frontMatter, publishing)
  if (frontMatterSource) {
    parts.push(frontMatterSource)
    partBlockIds.push([])
  }

  // Top-level Plate nodes
  for (let index = 0; index < value.length;) {
    const node = value[index]
    if (!node || typeof node !== "object") {
      index += 1
      continue
    }
    const el = node as TElement
    if (el.type === "footnoteDefinition") {
      index += 1
      continue
    }
    // IDs are used in source maps and media cache keys. A deterministic
    // fallback keeps documents with malformed/missing Plate IDs cacheable.
    const ids = [typeof el.id === "string" && el.id ? el.id : `block-${index}`]
    let out: string
    if (isListNode(el)) {
      const run: TElement[] = [el]
      index += 1
      while (index < value.length && value[index] && typeof value[index] === "object" && isListNode(value[index] as TElement)) {
        run.push(value[index] as TElement)
        ids.push(typeof (value[index] as TElement).id === "string" && (value[index] as TElement).id ? (value[index] as TElement).id as string : `block-${index}`)
        index += 1
      }
      out = serializeListRun(run, renderContext)
    } else {
      index += 1
      out = renderNode(el, renderContext)
    }
    if (out && out.trim()) {
      partBlockIds.push(ids)
      parts.push(out)
    }
  }

  // Emit source and map blocks in one pass. Searching for a rendered string
  // is ambiguous when two blocks render identical text and becomes expensive
  // for long documents.
  let source = ""
  const sourceMap: SourceMapEntry[] = []
  let line = 1
  for (let index = 0; index < parts.length; index += 1) {
    if (index > 0) {
      source += "\n\n"
      line += 2
    }
    const part = parts[index]
    const blockIds = partBlockIds[index]
    const startLine = line
    source += part
    line += part.split("\n").length - 1
    if (blockIds) {
      for (const blockId of blockIds) {
        sourceMap.push({ blockId, startLine, endLine: line })
      }
    }
  }

  return { source, sourceMap, diagnostics: renderContext.diagnostics }
}
