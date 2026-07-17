import { renderMarkdown } from "./markdown"

function escapeTypst(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/#/g, "\\#")
    .replace(/\$/g, "\\$")
}

export interface PdfOptions {
  pageNumbers: boolean
  pageNumberStart: number
  header: boolean
  footer: boolean
  syntaxHighlighting: boolean
  figureLabels: boolean
  figureLabelPrefix: string
  tableLabels: boolean
  tableLabelPrefix: string
  codeLabels: boolean
  codeLabelPrefix: string
  enforceMandatory: boolean
  accentColor?: string
  margin?: "compact" | "normal" | "wide"
  paperSize?: "a4" | "us-letter"
}

const defaultOptions: PdfOptions = {
  pageNumbers: true,
  pageNumberStart: 1,
  header: true,
  footer: true,
  syntaxHighlighting: true,
  figureLabels: true,
  figureLabelPrefix: "Figure",
  tableLabels: true,
  tableLabelPrefix: "Table",
  codeLabels: true,
  codeLabelPrefix: "Listing",
  enforceMandatory: false,
  accentColor: "",
  margin: "normal",
  paperSize: "a4",
}

function renderCover(data: any): string {
  const { title, author, subject, college, registrationNumber } = data
  const lines: string[] = []
  lines.push(`#align(center + top, [`)
  lines.push(`  #v(3cm)`)
  lines.push(`  #text(size: 32pt, weight: "bold")[${escapeTypst(title || "Untitled")}]`)
  lines.push(`  #v(1cm)`)
  if (college) lines.push(`  ${escapeTypst(college)}`)
  if (registrationNumber) lines.push(`  ${escapeTypst(registrationNumber)}`)
  lines.push(`  #v(1.5cm)`)
  if (subject) lines.push(`  ${escapeTypst(subject)}`)
  lines.push(`  #v(0.3cm)`)
  lines.push(`  ${escapeTypst(author || "")}`)
  lines.push(`  #v(1cm)`)
  lines.push(`  #datetime.today().display()`)
  lines.push(`])`)
  lines.push(`#pagebreak()`)
  return lines.join("\n")
}

function renderSection(data: any): string {
  const { heading, content } = data
  return `= ${escapeTypst(heading || "Section")}\n\n${renderMarkdown(content)}`
}

function renderCode(data: any): string {
  const { language, code, caption } = data
  const lang = language || "text"
  let result = `\`\`\`${lang}\n${code}\n\`\`\``
  if (caption) {
    result += `\n#align(center)[#text(size: 9pt, fill: luma(80))[${escapeTypst(caption)}]]`
  }
  return result
}

function renderImage(data: any, opts?: PdfOptions): string {
  const { _imageId, _ext, caption, width } = data
  if (!_imageId) return ""
  const path = `/images/${_imageId}.${_ext || "png"}`
  const imgWidth = width || "100%"
  if (caption) {
    if (opts?.figureLabels !== false) {
      const prefix = opts?.figureLabelPrefix || "Figure"
      return `#figure(\n  image("${path}", width: ${imgWidth}),\n  caption: [${escapeTypst(caption)}],\n  supplement: [${escapeTypst(prefix)}],\n)`
    }
    return `#figure(\n  image("${path}", width: ${imgWidth}),\n  caption: [${escapeTypst(caption)}],\n  supplement: none,\n  numbering: none,\n)`
  }
  return `#image("${path}", width: ${imgWidth})`
}

function renderProblem(data: any): string {
  const { number, question, solution } = data
  return `== Problem ${number}\n\n*Question:* ${question}\n\n*Solution:* ${solution}`
}

function renderTable(data: any, opts?: PdfOptions): string {
  const { caption, headers, rows, showHeader } = data
  const cols = Math.max(headers?.length || 1, 1)
  const colSpec = Array.from({ length: cols }, () => "auto").join(", ")

  const cells: string[] = []
  if (showHeader !== false && headers?.length) {
    for (const h of headers) {
      cells.push(`[${escapeTypst(h)}]`)
    }
  }
  for (const row of rows || []) {
    for (let i = 0; i < cols; i++) {
      cells.push(`[${escapeTypst(row[i] || "")}]`)
    }
  }

  if (caption) {
    const figureOpts = opts?.figureLabels !== false ? "" : ",\n  supplement: none,\n  numbering: none"
    return `#figure(\n  table(\n    columns: (${colSpec}),\n    ${cells.join(",\n    ")},\n  ),\n  caption: [${escapeTypst(caption)}]${figureOpts},\n)`
  }
  return `#table(\n  columns: (${colSpec}),\n  ${cells.join(",\n  ")},\n)`
}

function renderToc(data: any): string {
  const { title } = data
  return `#outline(title: [${escapeTypst(title || "Table of Contents")}])`
}

function renderAppendix(data: any): string {
  const { title, content } = data
  return `= Appendix: ${escapeTypst(title || "Appendix")}\n\n${content}`
}

function renderHr(): string {
  return `#line(length: 100%, stroke: 0.5pt)`
}

function renderPageBreak(): string {
  return `#pagebreak()`
}

function renderMath(data: any): string {
  const { equation, isBlock, caption } = data
  const eq = equation || ""
  if (!eq.trim()) return ""
  let result = isBlock ? `\n$ ${eq} $\n` : `$${eq}$`
  if (caption && isBlock) {
    result = `#figure(\n  $ ${eq} $,\n  caption: [${escapeTypst(caption)}],\n  supplement: [Equation],\n)`
  }
  return result
}

function renderChart(data: any): string {
  const { _imageId, caption } = data
  if (!_imageId) return ""
  if (caption) {
    return `#figure(\n  image("/images/${_imageId}.png", width: 100%),\n  caption: [${escapeTypst(caption)}],\n  supplement: [Figure],\n)`
  }
  return `#image("/images/${_imageId}.png", width: 100%)`
}

function renderMermaid(data: any): string {
  const { _imageId, caption, width } = data
  if (!_imageId) return ""
  const imgWidth = width || "100%"
  if (caption) {
    return `#figure(\n  image("/images/${_imageId}.svg", width: ${imgWidth}),\n  caption: [${escapeTypst(caption)}],\n  supplement: [Figure],\n)`
  }
  return `#image("/images/${_imageId}.svg", width: ${imgWidth})`
}

function renderGroup(data: any, opts?: PdfOptions): string {
  const { blocks } = data
  if (!blocks || !Array.isArray(blocks) || blocks.length === 0) return ""
  return blocks.map((b: any) => {
    const r = renderers[b.type]
    return r ? r(b.data, opts) : ""
  }).join("\n\n")
}

const renderers: Record<string, (data: any, opts?: PdfOptions) => string> = {
  cover: (data, _opts) => renderCover(data),
  section: (data, _opts) => renderSection(data),
  code: (data, _opts) => renderCode(data),
  image: (data, opts) => renderImage(data, opts),
  problem: (data) => renderProblem(data),
  table: (data, opts) => renderTable(data, opts),
  toc: (data) => renderToc(data),
  appendix: (data) => renderAppendix(data),
  hr: () => renderHr(),
  pagebreak: () => renderPageBreak(),
  math: (data) => renderMath(data),
  mermaid: (data) => renderMermaid(data),
  chart: (data) => renderChart(data),
  group: (data, opts) => renderGroup(data, opts),
}

function renderPageSetup(title: string, opts: PdfOptions): string {
  const { pageNumbers, pageNumberStart, header, footer, paperSize, margin, accentColor } = opts
  const settings: string[] = []

  const paper = paperSize || "a4"
  let marginStr = "2.5cm"
  if (margin === "compact") marginStr = "1.5cm"
  else if (margin === "wide") marginStr = "3.5cm"

  settings.push(`#set page(`)
  settings.push(`  paper: "${paper}",`)
  settings.push(`  margin: (top: ${marginStr}, bottom: ${marginStr}, left: ${marginStr}, right: ${marginStr}),`)
  if (header) {
    settings.push(`  header: align(left)[${escapeTypst(title)}],`)
  } else {
    settings.push(`  header: none,`)
  }
  if (pageNumbers && footer !== false) {
    settings.push(`  footer: context {`)
    settings.push(`    let p = counter(page).get().first()`)
    settings.push(`    if p >= ${pageNumberStart} {`)
    settings.push(`      align(center)[#counter(page).display()]`)
    settings.push(`    }`)
    settings.push(`  },`)
    settings.push(`  numbering: "1",`)
  } else {
    settings.push(`  footer: none,`)
    settings.push(`  numbering: none,`)
  }
  settings.push(`)`)
  settings.push(`#set text(font: "Latin Modern Roman")`)

  if (accentColor && accentColor.trim() !== "" && accentColor !== "#000000") {
    settings.push(`#show heading: set text(fill: rgb("${accentColor}"))`)
    settings.push(`#show link: set text(fill: rgb("${accentColor}"))`)
    settings.push(`#set table(stroke: 0.5pt + rgb("${accentColor}"))`)
    settings.push(`#set list(marker: text(fill: rgb("${accentColor}"))[•])`)
    settings.push(`#set enum(indent: 0pt, body-indent: 0.5em, numbering: n => text(fill: rgb("${accentColor}"))[#n.])`)
  }

  return settings.join("\n")
}

function renderSyntaxHighlighting(enabled: boolean): string {
  if (!enabled) {
    return `#show raw.where(block: true): set text(fill: black)`
  }
  return `#show raw.where(block: true): it => {
  set block(fill: luma(242), inset: 8pt, stroke: 0.5pt + luma(204), radius: 4pt)
  set text(size: 9pt)
  it
}`
}

export function renderTemplate(
  title: string,
  blocks: any[],
  options?: Partial<PdfOptions>
): string {
  const opts = { ...defaultOptions, ...options }

  const parts: string[] = []
  parts.push(renderPageSetup(title, opts))
  parts.push("")
  parts.push(renderSyntaxHighlighting(opts.syntaxHighlighting))
  parts.push("")

  for (const block of blocks) {
    const render = renderers[block.type]
    if (!render) continue
    parts.push(render(block.data, opts))
  }

  return parts.join("\n\n")
}
