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
  data: { language: string; code: string },
  _variant?: CodeVariant,
  opts?: PdfOptions,
): string {
  const { language, code } = data
  const lang = opts?.syntaxHighlighting !== false ? (language || "text") : ""
  return lang ? `\`\`\`${lang}\n${code}\n\`\`\`` : `\`\`\`\n${code}\n\`\`\``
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
  data: { term: string; definition: string; variant?: DefinitionVariant },
): string {
  const term = escapeTypst(data.term || "")
  const def = renderMarkdown(data.definition || "")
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

export function renderContact(data: { name: string; title: string; email: string; phone: string; location: string; links: { label: string; url: string }[]; layout?: string }): string {
  const { name, title, email, phone, location, links } = data
  if (!name && !title && !email && !phone && !location && !links?.length) return ""

  const contactLines: string[] = []
  if (email) contactLines.push(escapeTypst(email))
  if (phone) contactLines.push(escapeTypst(phone))
  if (location) contactLines.push(escapeTypst(location))
  for (const link of links || []) {
    if (link.url) {
      contactLines.push(`#link("${link.url}")[${escapeTypst(link.label || link.url)}]`)
    }
  }

  const infoBlock = contactLines.length > 0
    ? `#text(size: 9pt, fill: luma(100))[${contactLines.join("  \\  ")}]`
    : ""

  if (data.layout === "stacked") {
    return `#align(center)[
  #text(size: 24pt, weight: "bold")[${escapeTypst(name || "")}]
  ${title ? `#text(size: 12pt)[${escapeTypst(title)}]` : ""}
  ${infoBlock ? `#v(4pt)\n  ${infoBlock}` : ""}
]
#v(0.5em)`
  }

  const left: string[] = [`#text(size: 20pt, weight: "bold")[${escapeTypst(name || "")}]`]
  if (title) left.push(`#text(size: 11pt, fill: luma(120))[${escapeTypst(title)}]`)

  return `#grid(
  columns: (1fr, 1fr),
  align(left)[
    ${left.join("\n    ")}
  ],
  ${contactLines.length > 0 ? `align(right)[
    #text(size: 8.5pt)[${contactLines.join("\n    \\\n    ")}]
  ]` : `align(right)[]`},
)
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
  const left: string[] = [`#text(weight: "bold", size: 11pt)[${escapeTypst(school)}]`]
  if (degree) left.push(`#text(size: 10pt, fill: luma(120))[${escapeTypst(degree)}${field ? ", " + escapeTypst(field) : ""}]`)

  lines.push(`#grid(
  columns: (1fr, auto),
  align(left)[
    #stack(dir: ttb, spacing: 1pt)[
      ${left.join("\n      ")}
    ]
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

export function renderSkills(
  data: { groups: { name: string; skills: string[] }[]; layout?: string },
): string {
  const { groups } = data
  if (!groups?.length) return ""

  const parts: string[] = []
  for (const g of groups) {
    if (!g.name && !g.skills?.length) continue
    const skills = g.skills?.filter(Boolean) || []
    const skillStr = skills.length > 0
      ? skills.map((s) => `#text(size: 9pt)[${escapeTypst(s)}]`).join("  \\  ")
      : ""
    if (g.name) {
      parts.push(`#text(weight: "bold", size: 10pt)[${escapeTypst(g.name)}:]  ${skillStr}`)
    } else if (skillStr) {
      parts.push(skillStr)
    }
  }
  return parts.join("\n")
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


