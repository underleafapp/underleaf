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
  headerFooter: boolean
  pageNumberOffset: number
  syntaxHighlighting: boolean
}

const defaultOptions: PdfOptions = {
  pageNumbers: true,
  headerFooter: true,
  pageNumberOffset: 0,
  syntaxHighlighting: true,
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
    result += `\n*${escapeTypst(caption)}*`
  }
  return result
}

function renderImage(data: any): string {
  const { _imageId, _ext, caption } = data
  if (!_imageId) return ""
  const path = `/images/${_imageId}.${_ext || "png"}`
  if (caption) {
    return `#figure(\n  image("${path}", width: 100%),\n  caption: [${escapeTypst(caption)}],\n)`
  }
  return `#image("${path}", width: 100%)`
}

function renderProblem(data: any): string {
  const { number, question, solution } = data
  return `== Problem ${number}\n\n*Question:* ${renderMarkdown(question)}\n\n*Solution:* ${renderMarkdown(solution)}`
}

function renderTable(data: any): string {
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
    return `#figure(\n  table(\n    columns: (${colSpec}),\n    ${cells.join(",\n    ")},\n  ),\n  caption: [${escapeTypst(caption)}],\n)`
  }
  return `#table(\n  columns: (${colSpec}),\n  ${cells.join(",\n  ")},\n)`
}

const renderers: Record<string, (data: any) => string> = {
  cover: renderCover,
  section: renderSection,
  code: renderCode,
  image: renderImage,
  problem: renderProblem,
  table: renderTable,
}

function renderPageSetup(title: string, opts: PdfOptions): string {
  const { pageNumbers, headerFooter } = opts
  const settings: string[] = []

  settings.push(`#set page(`)
  settings.push(`  paper: "a4",`)
  settings.push(`  margin: (top: 2.5cm, bottom: 2.5cm, left: 2.5cm, right: 2.5cm),`)
  if (headerFooter) {
    settings.push(`  header: align(left)[${escapeTypst(title)}],`)
  } else {
    settings.push(`  header: none,`)
  }
  if (pageNumbers) {
    settings.push(`  footer: align(center)[#context counter(page).display()],`)
    settings.push(`  numbering: "1",`)
  } else {
    settings.push(`  footer: none,`)
    settings.push(`  numbering: none,`)
  }
  settings.push(`)`)
  settings.push(`#set text(font: "Latin Modern Roman")`)

  if (opts.pageNumberOffset > 0 && opts.pageNumbers) {
    settings.push(`#counter(page).update(${opts.pageNumberOffset})`)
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
  _templateName: string,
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
    parts.push(render(block.data))
  }

  return parts.join("\n\n")
}
