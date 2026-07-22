import { escapeTypst } from "./escape-typst"
import type { SectionVariant, CodeVariant, TableVariant, HrVariant, ProblemVariant, CalloutVariant, BlockquoteVariant, DefinitionVariant } from "@/types/block"
import { renderMarkdown } from "./markdown"
import type { PdfOptions } from "./render"

function alignContent(content: string, alignment?: string): string {
  if (!alignment || alignment === "left") return content
  return `#align(${alignment})[\n  ${content.replace(/\n/g, "\n  ")}\n]`
}

export function renderSection(
  data: { heading: string; content: string; alignment?: string; level?: number },
  variant?: SectionVariant,
): string {
  const { heading, content, alignment } = data
  const alignedContent = alignContent(content, alignment)
  const level = data.level || 1
  const headingPrefix = "=".repeat(level)
  const rawHeading = (heading || "").trim()

  if (!rawHeading) {
    return alignedContent
  }

  const cleanHeading = rawHeading
    .replace(/^[#=]+\s*/, "")
    .replace(/^(?:\d+|[A-Z])(?:\.\d+)*[\.\)]\s+/, "")
    .trim() || rawHeading

  switch (variant) {
    case "decorative":
      return `#block({\n  align(left)[\n    #box(rect(width: 3pt, height: 1em, fill: rgb("#4f46e5")))\n    #h(5pt)\n    #text(weight: "bold", size: 14pt)[${escapeTypst(cleanHeading)}]\n  ]\n})\n\n${alignedContent}`
    default:
      return `${headingPrefix} ${escapeTypst(cleanHeading)}\n\n${alignedContent}`
  }
}

export function renderCode(
  data: { language: string; code: string; caption: string },
  _variant?: CodeVariant,
  opts?: PdfOptions,
): string {
  const { language, code, caption } = data
  const lang = opts?.syntaxHighlighting !== false ? (language || "text") : ""
  const codeBlock = lang ? `\`\`\`${lang}\n${code}\n\`\`\`` : `\`\`\`\n${code}\n\`\`\``
  if (caption) {
    if (opts?.codeLabels !== false) {
      const prefix = opts?.codeLabelPrefix || "Listing"
      return `#figure(\n  ${codeBlock},\n  caption: [${escapeTypst(caption)}],\n  supplement: [${escapeTypst(prefix)}],\n)`
    }
    return `#figure(\n  ${codeBlock},\n  caption: [${escapeTypst(caption)}],\n  supplement: none,\n  numbering: none,\n)`
  }
  return codeBlock
}

export function renderTable(
  data: { caption: string; headers: string[]; rows: string[][]; showHeader?: boolean },
  variant?: TableVariant,
  opts?: PdfOptions,
): string {
  const { caption, headers, rows, showHeader } = data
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
  switch (variant) {
    case "compact":
      return `**Problem ${number}**  \n${question}\n\n*${solution}*`
    case "boxed":
      return `#block(stroke: 1pt + luma(200), inset: 10pt, radius: 4pt, width: 100%)[\n  == Problem ${number}\n\n  *Question:* ${question}\n\n  *Solution:* ${solution}\n]`
    default:
      return `== Problem ${number}\n\n*Question:* ${question}\n\n*Solution:* ${solution}`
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
  data: { term: string; definition: string; variant?: DefinitionVariant },
): string {
  const term = escapeTypst(data.term || "")
  const def = data.definition || ""
  switch (data.variant) {
    case "card":
      return `#block(stroke: 0.5pt + luma(200), inset: 10pt, radius: 4pt, width: 100%)[\n  *${term}*\n\n  ${def}\n]`
    default:
      return `*${term}:* ${def}`
  }
}

export function renderBlockquote(
  data: { quote: string; citation?: string; variant?: BlockquoteVariant },
): string {
  const quoteContent = renderMarkdown(data.quote || "")
  let result = `#block(fill: luma(245), inset: 10pt, radius: 4pt, width: 100%)[\n`
  if (data.variant === "bordered") {
    result += `  #block(stroke: 0.3pt + luma(180), inset: 6pt, radius: 2pt)[\n`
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


