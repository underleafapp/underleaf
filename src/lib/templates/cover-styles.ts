import { escapeTypst } from "./escape-typst"
type CoverVariant = "centered" | "minimal" | "academic"

function renderDefault(data: {
  title?: string
  author?: string
  subject?: string
  college?: string
  registrationNumber?: string
  date?: string
  lines?: { label: string; value: string }[]
}): string {
  const { title, author, subject, college, registrationNumber, date, lines } = data
  const details: string[] = []
  if (lines) {
    for (const line of lines) {
      if (line.label && line.value) {
        details.push(`  #text(size: 11pt)[${escapeTypst(line.label)}: ${escapeTypst(line.value)}]`)
      }
    }
  }
  const out: string[] = []
  out.push(`#align(center + top, [`)
  out.push(`  #v(3cm)`)
  out.push(`  #text(size: 32pt, weight: "bold")[${escapeTypst(title || "Untitled")}]`)
  out.push(`  #v(1cm)`)
  if (college) out.push(`  #text(size: 14pt, weight: "medium")[${escapeTypst(college)}]`)
  if (college && registrationNumber) out.push(`  #v(0.3cm)`)
  if (registrationNumber) out.push(`  ${escapeTypst(registrationNumber)}`)
  out.push(`  #v(1.5cm)`)
  if (subject) out.push(`  ${escapeTypst(subject)}`)
  out.push(`  #v(0.3cm)`)
  out.push(`  ${escapeTypst(author || "")}`)
  if (details.length > 0) {
    out.push(`  #v(0.3cm)`)
    out.push(details.join("\n  #v(0.2cm)\n"))
  }
  out.push(`  #v(1cm)`)
  if (date?.trim()) {
    out.push(`  ${escapeTypst(date.trim())}`)
  }
  out.push(`])`)
  out.push(`#pagebreak()`)
  return out.join("\n")
}

function renderMinimal(data: {
  title?: string
  author?: string
  subject?: string
  college?: string
  registrationNumber?: string
  date?: string
  lines?: { label: string; value: string }[]
}): string {
  const { title, author, subject, college, registrationNumber, date, lines } = data
  const l: string[] = []
  l.push(`#align(left, [`)
  l.push(`  #v(4cm)`)
  l.push(`  #text(size: 36pt, weight: "bold")[${escapeTypst(title || "Untitled")}]`)
  l.push(`  #v(0.6cm)`)
  if (subject) l.push(`  #text(size: 14pt, fill: luma(120))[${escapeTypst(subject)}]`)
  l.push(`  #v(2cm)`)
  l.push(`  #line(length: 40%, stroke: 1pt)`)
  l.push(`  #v(0.8cm)`)
  
  let hasContentBefore = false
  if (author) {
    l.push(`  #text(size: 12pt)[${escapeTypst(author)}]`)
    hasContentBefore = true
  }
  if (college) {
    if (hasContentBefore) l.push(` \\`)
    l.push(`  #text(size: 13pt, weight: "medium")[${escapeTypst(college)}]`)
    hasContentBefore = true
  }
  if (registrationNumber) {
    if (hasContentBefore) l.push(` \\`)
    l.push(`  #text(size: 11pt, fill: luma(120))[${escapeTypst(registrationNumber)}]`)
    hasContentBefore = true
  }

  if (lines) {
    for (const line of lines) {
      if (line.label && line.value) {
        if (hasContentBefore) l.push(` \\`)
        l.push(`  #text(size: 11pt)[${escapeTypst(line.label)}: ${escapeTypst(line.value)}]`)
        hasContentBefore = true
      }
    }
  }

  if (date?.trim()) {
    l.push(`  #v(0.3cm)`)
    l.push(`  #text(fill: luma(120), size: 10pt)[${escapeTypst(date.trim())}]`)
  }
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
  date?: string
  lines?: { label: string; value: string }[]
}): string {
  const { title, author, subject, college, registrationNumber, date, lines } = data
  const l: string[] = []
  l.push(`#align(center, [`)
  l.push(`  #v(2.5cm)`)
  if (college) l.push(`  #text(size: 16pt, weight: "bold")[${escapeTypst(college)}]`)
  if (college) l.push(`  #v(1cm)`)
  l.push(`  #block(width: 60%, stroke: 1pt + black, height: 0pt)`)
  l.push(`  #v(1cm)`)
  l.push(`  #text(size: 28pt, weight: "bold")[${escapeTypst(title || "Untitled")}]`)
  l.push(`  #v(0.5cm)`)
  if (subject) l.push(`  #text(size: 13pt)[${escapeTypst(subject)}]`)
  l.push(`  #v(2cm)`)

  const details: string[] = []
  if (author) details.push(`  #text(size: 12pt)[${escapeTypst(author)}]`)
  if (registrationNumber) details.push(`  #text(size: 11pt, fill: luma(100))[${escapeTypst(registrationNumber)}]`)
  if (lines) {
    for (const line of lines) {
      if (line.label && line.value) {
        details.push(`  #text(size: 11pt)[${escapeTypst(line.label)}: ${escapeTypst(line.value)}]`)
      }
    }
  }

  if (details.length > 0) {
    l.push(details.join("\n  #v(0.2cm)\n"))
  }

  if (date?.trim()) {
    l.push(`  #v(1.5cm)`)
    l.push(`  #text(size: 10pt, fill: luma(100))[${escapeTypst(date.trim())}]`)
  }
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
    date?: string
    lines?: { label: string; value: string }[]
  },
  variant?: CoverVariant,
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
