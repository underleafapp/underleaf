function escapeTypst(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/#/g, "\\#")
    .replace(/\$/g, "\\$")
}

export type CoverStyle = "centered" | "minimal" | "academic"

function renderDefault(data: {
  title?: string
  author?: string
  subject?: string
  college?: string
  registrationNumber?: string
}): string {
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

function renderMinimal(data: {
  title?: string
  author?: string
  subject?: string
  college?: string
  registrationNumber?: string
}): string {
  const { title, author, subject, college, registrationNumber } = data
  const l: string[] = []
  l.push(`#align(left, [`)
  l.push(`  #v(4cm)`)
  l.push(`  #text(size: 36pt, weight: "bold")[${escapeTypst(title || "Untitled")}]`)
  l.push(`  #v(0.6cm)`)
  if (subject) l.push(`  #text(size: 14pt, fill: luma(120))[${escapeTypst(subject)}]`)
  l.push(`  #v(2cm)`)
  l.push(`  #line(length: 40%, stroke: 1pt)`)
  l.push(`  #v(0.8cm)`)
  const authorStr = [author, college, registrationNumber].filter(Boolean).join(" \\ ")
  if (authorStr) l.push(`  ${escapeTypst(authorStr)}`)
  l.push(`  #v(0.3cm)`)
  l.push(`  #text(fill: luma(120), size: 10pt)[${escapeTypst(new Date().toLocaleDateString())}]`)
  l.push(`])`)
  l.push(`#pagebreak()`)
  return l.join("\n")
}

function renderAcademic(data: {
  title?: string
  author?: string
  subject?: string
  college?: string
  registrationNumber?: string
  lines?: { label: string; value: string }[]
}): string {
  const { title, author, subject, college, registrationNumber, lines } = data
  const l: string[] = []
  l.push(`#align(center, [`)
  l.push(`  #v(2.5cm)`)
  if (college) l.push(`  #text(size: 14pt, weight: "bold")[${escapeTypst(college)}]`)
  if (college) l.push(`  #v(1cm)`)
  l.push(`  #block(width: 60%, stroke: 1pt + black, height: 0pt)`)
  l.push(`  #v(1cm)`)
  l.push(`  #text(size: 28pt, weight: "bold")[${escapeTypst(title || "Untitled")}]`)
  l.push(`  #v(0.5cm)`)
  if (subject) l.push(`  #text(size: 13pt)[${escapeTypst(subject)}]`)
  l.push(`  #v(2cm)`)
  if (author) l.push(`  #text(size: 12pt)[${escapeTypst(author)}]`)
  if (registrationNumber) l.push(`  #text(size: 11pt, fill: luma(100))[${escapeTypst(registrationNumber)}]`)
  if (lines) {
    for (const line of lines) {
      if (line.label && line.value) {
        l.push(`  #text(size: 11pt)[${escapeTypst(line.label)}: ${escapeTypst(line.value)}]`)
      }
    }
  }
  l.push(`  #v(1.5cm)`)
  l.push(`  #text(size: 10pt, fill: luma(100))[${escapeTypst(new Date().toLocaleDateString())}]`)
  l.push(`])`)
  l.push(`#pagebreak()`)
  return l.join("\n")
}

export function renderCover(
  data: {
    title?: string
    author?: string
    subject?: string
    college?: string
    registrationNumber?: string
    lines?: { label: string; value: string }[]
  },
  variant?: CoverStyle,
): string {
  switch (variant) {
    case "minimal":
      return renderMinimal(data)
    case "academic":
      return renderAcademic(data)
    default:
      return renderDefault(data)
  }
}
