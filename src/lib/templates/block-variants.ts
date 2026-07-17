export type SectionVariant = "plain" | "decorative" | "numbered"

export function renderSection(
  data: { heading: string; content: string },
  variant?: SectionVariant,
): string {
  const { heading, content } = data
  switch (variant) {
    case "decorative":
      return `#block({\n  align(left)[\n    #rect(width: 3pt, height: 1em, fill: rgb("#4f46e5"), display: "inline-block")\n    #h(5pt)\n    #text(weight: "bold", size: 14pt)[${escapeTypst(heading || "Section")}]\n  ]\n})\n\n${content}`
    case "numbered":
      return `= ${escapeTypst(heading || "Section")}\n\n${content}`
    default:
      return `= ${escapeTypst(heading || "Section")}\n\n${content}`
  }
}

export type CodeVariant = "default" | "minimal" | "bordered" | "terminal"

export function renderCode(
  data: { language: string; code: string; caption: string },
  _variant?: CodeVariant,
): string {
  const { language, code, caption } = data
  const lang = language || "text"
  let result = `\`\`\`${lang}\n${code}\n\`\`\``
  if (caption) {
    result += `\n#align(center)[#text(size: 9pt, fill: luma(80))[${escapeTypst(caption)}]]`
  }
  return result
}

export type TableVariant = "default" | "striped" | "bordered" | "minimal"

export function renderTable(
  data: { caption: string; headers: string[]; rows: string[][]; showHeader?: boolean },
  variant?: TableVariant,
): string {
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

  let tableContent: string
  if (variant === "striped") {
    const stripedCells = cells.map((cell, i) => {
      const rowIndex = Math.floor(i / cols)
      return rowIndex % 2 === 0 ? cell : `table.cell(fill: luma(245), ${cell})`
    })
    tableContent = `#table(\n  columns: (${colSpec}),\n  ${stripedCells.join(",\n  ")},\n)`
  } else if (variant === "bordered") {
    tableContent = `#table(\n  columns: (${colSpec}),\n  stroke: 0.5pt + black,\n  ${cells.join(",\n  ")},\n)`
  } else if (variant === "minimal") {
    tableContent = `#table(\n  columns: (${colSpec}),\n  stroke: none,\n  ${cells.join(",\n  ")},\n)`
  } else {
    tableContent = `#table(\n  columns: (${colSpec}),\n  ${cells.join(",\n  ")},\n)`
  }

  if (caption) {
    return `#figure(\n  ${tableContent.replace(/^#table/, "table")},\n  caption: [${escapeTypst(caption)}],\n)`
  }
  return tableContent
}

export type HrVariant = "line" | "dashed" | "dotted" | "thick" | "spacer"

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

export type ProblemVariant = "standard" | "compact" | "boxed"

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

function escapeTypst(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/#/g, "\\#")
    .replace(/\$/g, "\\$")
}
