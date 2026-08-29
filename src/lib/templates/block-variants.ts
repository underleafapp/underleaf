import { escapeTypst, normalizeColor, sanitizeLabel } from "./escape-typst"
import type { SectionVariant, CodeVariant, TableVariant, HrVariant, ProblemVariant, CalloutVariant, BlockquoteVariant, DefinitionVariant } from "@/types/block"
import { renderMarkdown, renderMarkdownInline } from "./markdown"
import type { PdfOptions } from "./render"

function alignContent(content: string, alignment?: string): string {
  if (!alignment) alignment = "left"
  return `#align(${alignment})[\n  ${content.replace(/\n/g, "\n  ")}\n]`
}

function wrapInColumns(content: string, columns?: number): string {
  if (!columns || columns <= 1) return content
  return `#columns(${columns})[\n  ${content.replace(/\n/g, "\n  ")}\n]`
}

/**
 * True when the section renderer emits real content (and therefore any
 * label). Shared with the editor's ref-target picker (block-labels.ts) so
 * emission rules can never drift from the renderer. Mirrors the heading-less
 * branch of renderSection exactly: content is expected pre-markdown-rendered,
 * the same string the renderer checks.
 */
export function sectionEmitsOutput(data: { heading?: string; content?: string; backgroundColor?: string }): boolean {
  const rawHeading = (data.heading ?? "").trim()
  const rawContent = (data.content ?? "").trim()
  const bg = normalizeColor(data.backgroundColor)
  if (!rawHeading) return !!(rawContent || bg)
  return true
}

/**
 * True when a section's label lands on an element Typst can reference
 * (verified in src/lib/integration/ref-labels-wasm.test.ts). A label
 * attaches to the closest preceding element: with a heading it lands on the
 * heading (referenceable — also when nested inside a bg-block); decorative
 * variants emit a `#block`, and heading-less sections emit the label after a
 * `#block` (bg), `#align` (alignment) or the last content element (a
 * paragraph) — Typst refuses all three. Picker-only: the renderer still
 * emits these labels, so hand-written refs behave as before.
 */
export function sectionLabelIsReferenceable(data: { heading?: string; variant?: string }): boolean {
  if (data.variant === "decorative") return false
  return !!(data.heading ?? "").trim()
}

export function renderHeading(
  data: { text: string; level?: number; variant?: SectionVariant; accentColor?: string; label?: string },
  opts?: { accentColor?: string; headingNumbering?: string },
): string {
  const { text: rawText, level = 1, variant = "plain", accentColor, label: rawLabel } = data
  const text = (rawText || "").trim()
  if (!text) return ""
  const cleanHeading = text
    .replace(/^[#=]+\s*/, "")
    .replace(/^(?:\d+|[A-Z])(?:\.\d+)*[\.\)]\s+/, "")
    .trim() || text
  const label = opts?.headingNumbering ? sanitizeLabel(rawLabel || "") : ""
  const headingPrefix = "=".repeat(Math.max(1, Math.min(6, level)))
  const formattedHeading = renderMarkdownInline(cleanHeading) || escapeTypst(cleanHeading)

  let headingOut: string
  switch (variant) {
    case "decorative": {
      const barColor = normalizeColor(accentColor?.trim() || opts?.accentColor?.trim()) || "#4f46e5"
      headingOut = `#block({\n  align(left)[\n    #box(rect(width: 3pt, height: 1em, fill: rgb("${barColor}")))\n    #h(5pt)\n    #text(weight: "bold", size: 14pt)[${formattedHeading}]\n  ]\n})`
      if (label) headingOut += ` <${label}>`
      break
    }
    default:
      headingOut = `${headingPrefix} ${formattedHeading}`
      if (label) headingOut += ` <${label}>`
  }
  return headingOut
}

export function renderParagraph(
  data: { content: string; alignment?: string },
): string {
  const content = renderMarkdown(data.content || "")
  if (!content.trim()) return ""
  return alignContent(content, data.alignment)
}

export function renderSection(
  data: { heading: string; content: string; alignment?: string; level?: number; columns?: number; backgroundColor?: string; accentColor?: string; label?: string },
  variant?: SectionVariant,
  opts?: { accentColor?: string; headingNumbering?: string },
): string {
  const { heading, content, alignment, columns, backgroundColor, accentColor, label: rawLabel } = data
  let body = content

  body = alignContent(body, alignment)
  body = wrapInColumns(body, columns)

  const level = data.level || 1
  const headingPrefix = "=".repeat(level)
  const rawHeading = (heading || "").trim()
  const label = opts?.headingNumbering ? sanitizeLabel(rawLabel || "") : ""
  const bg = normalizeColor(backgroundColor)

  if (!sectionEmitsOutput({ heading, content, backgroundColor })) return ""

  if (!rawHeading) {
    const output = bg
      ? `#block(fill: rgb("${bg}"), inset: 8pt, radius: 4pt)[\n  ${body.replace(/\n/g, "\n  ")}\n]`
      : body
    return label ? `${output}\n<${label}>` : output
  }

  const cleanHeading = rawHeading
    .replace(/^[#=]+\s*/, "")
    .replace(/^(?:\d+|[A-Z])(?:\.\d+)*[\.\)]\s+/, "")
    .trim() || rawHeading
  const formattedHeading = renderMarkdownInline(cleanHeading) || escapeTypst(cleanHeading)

  let headingOut: string
  switch (variant) {
    case "decorative": {
      const barColor = normalizeColor(accentColor?.trim() || opts?.accentColor?.trim()) || "#4f46e5"
      headingOut = `#block({\n  align(left)[\n    #box(rect(width: 3pt, height: 1em, fill: rgb("${barColor}")))\n    #h(5pt)\n    #text(weight: "bold", size: 14pt)[${formattedHeading}]\n  ]\n})`
      if (label) headingOut += ` <${label}>`
      break
    }
    default:
      headingOut = `${headingPrefix} ${formattedHeading}`
      if (label) headingOut += ` <${label}>`
  }

  const sectionBody = `${headingOut}\n\n${body}`
  if (bg) {
    return `#block(fill: rgb("${bg}"), inset: 8pt, radius: 4pt)[\n  ${sectionBody.replace(/\n/g, "\n  ")}\n]`
  }
  return sectionBody
}

function rawDelimiter(code: string): string {
  const runs = code.match(/`+/g)
  const maxRun = runs ? Math.max(...runs.map((r) => r.length)) : 0
  return "`".repeat(Math.max(3, maxRun + 1))
}

export function renderCode(
  data: { language: string; code: string; backgroundColor?: string; label?: string },
  _variant?: CodeVariant,
  opts?: Partial<PdfOptions>,
): string {
  const { language, code, backgroundColor, label: rawLabel } = data
  const lang = opts?.syntaxHighlighting !== false ? (language || "text") : ""
  const numberedCode = opts?.lineNumbers ? addLineNumbers(code) : code
  const ticks = rawDelimiter(numberedCode)
  const codeBlock = lang ? `${ticks}${lang}\n${numberedCode}\n${ticks}` : `${ticks}\n${numberedCode}\n${ticks}`
  const bg = normalizeColor(backgroundColor)
  const label = sanitizeLabel(rawLabel || "")
  let result = bg
    ? `#block(fill: rgb("${bg}"), inset: 8pt, radius: 4pt)[\n  ${codeBlock.replace(/\n/g, "\n  ")}\n]`
    : codeBlock
  if (label) {
    result = opts?.figureLabels !== false
      ? `#figure(\n  ${result},\n  caption: none,\n)`
      : `#figure(\n  ${result},\n  caption: none,\n  numbering: none,\n)`
  }
  return result
}

function addLineNumbers(code: string): string {
  const lines = code.split("\n")
  const numWidth = String(lines.length).length
  return lines.map((line, i) => {
    const num = String(i + 1)
    const prefix = " ".repeat(numWidth - num.length) + num + " │ "
    return prefix + line
  }).join("\n")
}

export function renderTable(
  data: { caption: string; headers: string[]; rows: string[][]; showHeader?: boolean; label?: string },
  variant?: TableVariant,
  opts?: PdfOptions,
): string {
  const { caption, headers, rows, showHeader, label: rawLabel } = data
  const label = sanitizeLabel(rawLabel || "")
  const cols = Math.max(headers?.length || 1, 1)
  const colSpec = Array.from({ length: cols }, () => "auto").join(", ")

  const headerCells: string[] = []
  const bodyCells: string[] = []
  if (showHeader !== false && headers?.length) {
    for (const h of headers) {
      headerCells.push(`table.cell(fill: luma(220))[*${escapeTypst(h)}*]`)
    }
  }
  for (const row of rows || []) {
    for (let i = 0; i < cols; i++) {
      bodyCells.push(`[${escapeTypst(row[i] || "")}]`)
    }
  }

  const allCells = headerCells.length > 0
    ? [...headerCells, ...bodyCells]
    : bodyCells

  let tableContent: string
  if (variant === "minimal") {
    tableContent = `#table(\n  columns: (${colSpec}),\n  stroke: none,\n  ${allCells.join(",\n  ")},\n)`
  } else {
    tableContent = `#table(\n  columns: (${colSpec}),\n  stroke: 0.5pt + luma(160),\n  ${allCells.join(",\n  ")},\n)`
  }

  if (caption) {
    if (opts?.tableLabels !== false) {
      const prefix = opts?.tableLabelPrefix || "Table"
      return `#figure(\n  ${tableContent.replace(/^#table/, "table")},\n  caption: [${escapeTypst(caption)}],\n  supplement: [${escapeTypst(prefix)}],\n)`
    }
    return `#figure(\n  ${tableContent.replace(/^#table/, "table")},\n  caption: [${escapeTypst(caption)}],\n  supplement: none,\n  numbering: none,\n)`
  }
  if (label) {
    if (opts?.tableLabels !== false) {
      return `#figure(\n  ${tableContent.replace(/^#table/, "table")},\n  caption: none,\n)`
    }
    return `#figure(\n  ${tableContent.replace(/^#table/, "table")},\n  caption: none,\n  numbering: none,\n)`
  }
  return tableContent
}

export function renderHr(variant?: HrVariant): string {
  switch (variant) {
    case "dashed":
      return `#line(length: 100%, stroke: (paint: luma(160), thickness: 1pt, dash: "dashed"))`
    case "dotted":
      return `#line(length: 100%, stroke: (paint: luma(120), thickness: 0.5pt, dash: "dotted"))`
    case "thick":
      return `#line(length: 100%, stroke: 3pt + luma(200))`
    case "spacer":
      return `#v(1em)`
    default:
      return `#line(length: 100%, stroke: 0.5pt)`
  }
}

export function renderProblem(
  data: { number: number; question: string; solution: string },
  variant?: ProblemVariant,
): string {
  const { number, question, solution } = data
  const q = escapeTypst(question || "")
  const s = escapeTypst(solution || "")
  switch (variant) {
    case "compact":
      return `**Problem ${number}**  \n${q}\n\n*${s}*`
    case "boxed":
      return `#block(stroke: 1pt + luma(200), inset: 10pt, radius: 4pt, width: 100%)[\n  == Problem ${number}\n\n  *Question:* ${q}\n\n  *Solution:* ${s}\n]`
    default:
      return `== Problem ${number}\n\n*Question:* ${q}\n\n*Solution:* ${s}`
  }
}

const CALLOUT_COLORS: Record<CalloutVariant, { border: string; fill: string }> = {
  info: { border: "3B82F6", fill: "DBEAFE" },
  warning: { border: "F59E0B", fill: "FEF3C7" },
  tip: { border: "10B981", fill: "D1FAE5" },
  danger: { border: "EF4444", fill: "FEE2E2" },
  note: { border: "6B7280", fill: "F3F4F6" },
}

export function renderCallout(
  data: { content: string; variant?: CalloutVariant },
): string {
  const c = CALLOUT_COLORS[data.variant ?? "info"]
  const content = renderMarkdown(data.content || "")
  return `#block(
  fill: rgb("#${c.fill}"),
  stroke: 0.5pt + rgb("#${c.border}"),
  inset: 10pt,
  radius: 4pt,
  width: 100%,
)[
  ${content.replace(/\n/g, "\n  ")}
]`
}

export function renderDefinition(
  data: { term: string; definition: string; variant?: DefinitionVariant; cardBackground?: string },
): string {
  const term = escapeTypst(data.term || "")
  const def = renderMarkdown(data.definition || "")
  switch (data.variant) {
    case "card": {
      const fill = normalizeColor(data.cardBackground) ? `fill: rgb("${normalizeColor(data.cardBackground)}"),` : ""
      return `#block(${fill} stroke: 0.5pt + luma(200), inset: 10pt, radius: 4pt, width: 100%)[\n  *${term}*\n\n  ${def}\n]`
    }
    default:
      return `*${term}:* ${def}`
  }
}

export function renderBlockquote(
  data: { quote: string; citation?: string; variant?: BlockquoteVariant; accentColor?: string },
): string {
  const quoteContent = renderMarkdown(data.quote || "")
  const borderColor = normalizeColor(data.accentColor) ? `rgb("${normalizeColor(data.accentColor)}")` : "luma(180)"
  let result = `#block(fill: luma(245), inset: 10pt, radius: 4pt, width: 100%)[\n`
  if (data.variant === "bordered") {
    result += `  #block(stroke: 0.3pt + ${borderColor}, inset: 6pt, radius: 2pt)[\n`
    result += `    ${quoteContent.replace(/\n/g, "\n    ")}\n`
    result += `  ]\n`
  } else {
    result += `  ${quoteContent.replace(/\n/g, "\n  ")}\n`
  }
  if (data.citation) {
    result += `  #v(4pt)\n  #align(right)[--- ${escapeTypst(data.citation)}]\n`
  }
  result += `]`
  return result
}

export function renderContact(data: { name: string; title: string; email: string; phone: string; location: string; links: { label: string; url: string }[]; layout?: string }): string {
  const { name, title, email, phone, location, links } = data
  if (!name && !title && !email && !phone && !location && !links?.length) return ""

  const items: string[] = []
  if (title) items.push(escapeTypst(title))
  if (email) items.push(escapeTypst(email))
  if (phone) items.push(escapeTypst(phone))
  if (location) items.push(escapeTypst(location))
  for (const link of links || []) {
    if (link.url) {
      items.push(`#link("${link.url}")[${escapeTypst(link.label || link.url)}]`)
    }
  }

  const infoLine = items.length > 0
    ? `#text(size: 9pt)[${items.join("  ·  ")}]`
    : ""

  return `#align(center)[
  #text(size: 24pt, weight: "bold")[${escapeTypst(name || "")}]
  ${infoLine ? `#v(2pt)\n  ${infoLine}` : ""}
]
#v(0.5em)`
}

export function renderExperience(
  data: { company: string; location: string; role: string; startDate: string; endDate: string; isCurrent: boolean; description: string; bullets: string[]; technologies: string[] },
): string {
  const { company, location, role, startDate, endDate, isCurrent, description, bullets, technologies } = data
  if (!company && !role) return ""

  const lines: string[] = []
  lines.push(`#grid(
  columns: (1fr, auto),
  align(left)[
    #text(weight: "bold", size: 11pt)[${escapeTypst(role || "")}]${company ? `#h(4pt)#text(size: 10pt, fill: luma(120))[${escapeTypst("at " + company)}]` : ""}
  ],
  align(right)[
    #text(size: 9pt, fill: luma(100))[${escapeTypst(startDate || "")}${endDate || isCurrent ? " -- " + (isCurrent ? "Present" : escapeTypst(endDate)) : ""}]${location ? `#h(4pt)#text(size: 9pt, fill: luma(100))[${escapeTypst(location)}]` : ""}
  ],
)`)
  if (description) {
    lines.push(renderMarkdown(description))
  }
  if (bullets?.length > 0 && bullets[0]) {
    for (const b of bullets) {
      if (b.trim()) {
        lines.push(`- ${b}`)
      }
    }
  }
  if (technologies?.length > 0) {
    lines.push(`#text(size: 8.5pt, fill: luma(130))[${technologies.map((t) => escapeTypst(t)).join("  \\  ")}]`)
  }

  return lines.join("\n")
}

export function renderEducation(
  data: { school: string; degree: string; field: string; startDate: string; endDate: string; gpa: string; honors: string; relevantCoursework: string },
): string {
  const { school, degree, field, startDate, endDate, gpa, honors, relevantCoursework } = data
  if (!school) return ""

  const lines: string[] = []
  lines.push(`#grid(
  columns: (1fr, auto),
  align(left)[
    #text(weight: "bold", size: 11pt)[${escapeTypst(school)}]
    ${degree ? `#linebreak()\n    #text(size: 10pt, fill: luma(120))[${escapeTypst(degree)}${field ? ", " + escapeTypst(field) : ""}]` : ""}
  ],
  align(right)[
    #text(size: 9pt, fill: luma(100))[${escapeTypst(startDate || "")}${endDate ? " -- " + escapeTypst(endDate) : ""}]
  ],
)`)
  if (gpa) lines.push(`#text(size: 9pt)[GPA: ${escapeTypst(gpa)}]`)
  if (honors) lines.push(`#text(size: 9pt)[${escapeTypst(honors)}]`)
  if (relevantCoursework) lines.push(`#text(size: 9pt, fill: luma(120))[Relevant Coursework: ${escapeTypst(relevantCoursework)}]`)

  return lines.join("\n")
}

export function renderProject(
  data: { name: string; role: string; url: string; description: string; technologies: string[]; bullets: string[]; startDate: string; endDate: string },
): string {
  const { name, role, url, description, technologies, bullets, startDate, endDate } = data
  if (!name) return ""

  const lines: string[] = []
  const titleParts: string[] = [`#text(weight: "bold", size: 11pt)[${escapeTypst(name)}]`]
  if (role) titleParts.push(`#text(size: 10pt, fill: luma(120))[${escapeTypst(role)}]`)
  if (url) titleParts.push(`#link("${url}")[${escapeTypst(url.replace(/^https?:\/\//, ""))}]`)

  lines.push(`#grid(
  columns: (1fr, auto),
  align(left)[
    ${titleParts.join("\n    ")}
  ],
  align(right)[
    #text(size: 9pt, fill: luma(100))[${escapeTypst(startDate || "")}${endDate ? " -- " + escapeTypst(endDate) : ""}]
  ],
)`)
  if (description) lines.push(renderMarkdown(description))
  if (bullets?.length > 0 && bullets[0]) {
    for (const b of bullets) {
      if (b.trim()) lines.push(`    - ${b}`)
    }
  }
  if (technologies?.length > 0) {
    lines.push(`#text(size: 8.5pt, fill: luma(130))[${technologies.map((t) => escapeTypst(t)).join("  \\  ")}]`)
  }

  return lines.join("\n")
}

export function renderShape(data: { shapeType?: string; width?: string; height?: string; fill?: string; stroke?: string; strokeWidth?: number }): string {
  const { shapeType, width, height, fill, stroke, strokeWidth } = data
  const w = width || "100%"
  const h = height || "50pt"
  const fillColor = normalizeColor(fill)
  const strokeColor = normalizeColor(stroke)
  const fillAttr = fillColor ? `fill: rgb("${fillColor}"),` : "fill: none,"
  const strokeAttr = strokeColor ? `stroke: ${strokeWidth || 1}pt + rgb("${strokeColor}"),` : ""
  switch (shapeType) {
    case "circle":
      return `#place(center + top, dy: 0pt)[#circle(${fillAttr} ${strokeAttr} width: ${w}, height: ${h})]`
    case "line":
      return `#line(end: (${w}, 0pt), stroke: ${strokeWidth || 1}pt + rgb("${strokeColor || "#000000"}"))`
    default:
      return `#place(center + top, dy: 0pt)[#rect(${fillAttr} ${strokeAttr} width: ${w}, height: ${h})]`
  }
}

export function renderList(data: { ordered?: boolean; items?: string[]; start?: number }): string {
  const { ordered, items, start } = data
  if (!items?.length) return ""
  const marker = ordered ? "+ " : "- "
  const lines: string[] = []
  for (const item of items) {
    if (!item.trim()) continue
    const rendered = renderMarkdown(item).trim()
    if (!rendered) continue
    const coerced = rendered
      .split("\n")
      .map((line) => line.replace(/^(\s*)[-+*]\s/, `$1${marker}`))
      .join("\n")
    if (/^[-+*]\s/.test(coerced)) {
      lines.push(coerced)
    } else {
      const [firstLine, ...restLines] = coerced.split("\n")
      lines.push(marker + firstLine)
      for (const line of restLines) lines.push(line.trim() ? `  ${line}` : "")
    }
  }
  if (ordered && start && start > 1) {
    return `#set enum(start: ${start})\n${lines.join("\n")}`
  }
  return lines.join("\n")
}

export function renderFootnote(data: { content?: string }): string {
  const { content } = data
  if (!content?.trim()) return ""
  return `#footnote[${renderMarkdown(content)}]`
}

export function renderRef(data: { target?: string }): string {
  const target = sanitizeLabel(data.target || "")
  if (!target) return ""
  return `#ref(<${target}>)`
}

function bibValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}").replace(/"/g, '\\"')
}

export function sanitizeBibKey(key: string): string {
  return key.replace(/[^A-Za-z0-9_:./+-]/g, "-")
}

export function renderBibliography(data: { title?: string; entries?: Array<{ key: string; title: string; author: string; year: string; publisher?: string; journal?: string; volume?: string; issue?: string; pages?: string; url?: string; doi?: string }> }): string {
  const { title, entries } = data
  if (!entries?.length) return ""
  const parts: string[] = []
  if (title) parts.push(`= ${escapeTypst(title)}`)
  const usedKeys = new Set<string>()
  const bibs: string[] = []
  for (const e of entries) {
    if (!e.key) continue
    const fields: string[] = []
    if (e.title) fields.push(`title = {${bibValue(e.title)}}`)
    if (e.author) fields.push(`author = {${bibValue(e.author)}}`)
    if (e.year) fields.push(`year = {${bibValue(e.year)}}`)
    if (e.journal) fields.push(`journal = {${bibValue(e.journal)}}`)
    if (e.publisher) fields.push(`publisher = {${bibValue(e.publisher)}}`)
    if (e.volume) fields.push(`volume = {${bibValue(e.volume)}}`)
    if (e.issue) fields.push(`number = {${bibValue(e.issue)}}`)
    if (e.pages) fields.push(`pages = {${bibValue(e.pages)}}`)
    if (e.url) fields.push(`url = {${bibValue(e.url)}}`)
    if (e.doi) fields.push(`doi = {${bibValue(e.doi)}}`)
    if (fields.length === 0) continue
    let bibKey = sanitizeBibKey(e.key)
    if (usedKeys.has(bibKey)) {
      let n = 2
      while (usedKeys.has(`${bibKey}-${n}`)) n++
      bibKey = `${bibKey}-${n}`
    }
    usedKeys.add(bibKey)
    const bib = [`@article{${bibKey},`, ...fields.map(f => `  ${f},`), "}"].join("\\n") + "\\n"
    bibs.push(bib)
  }
  if (bibs.length === 0) return ""
  parts.push(`#bibliography(bytes("${bibs.join("\\n")}"), full: true)`)
  return parts.join("\n\n")
}
