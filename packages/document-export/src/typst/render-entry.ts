import type { TElement } from "platejs"
import {
  entryDateRange,
  entryKindOf,
  entryLinks,
  entryList,
  entryText,
  entryVariantOf,
} from "@underleaf/document-core/entry"
import { convertLatexMathSafely } from "./serialize-text"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"

/**
 * Record blocks (`entry`): resume positions, degrees, projects, a contact
 * header and numbered problems. Every value is escaped through typstWriter;
 * problem text may hold inline `$…$` math, which goes through the same safe
 * LaTeX conversion as inline equations (unconvertible math prints as code).
 */

type Entry = Readonly<Record<string, unknown>>

const MUTED = "luma(90)"

const t = (value: string) => typstWriter.text(value)
const str = (value: string) => `"${typstWriter.string(value)}"`

/** Plain text with `$…$` spans as math; a `\$` stays a dollar sign. */
export function entryRichText(value: string): string {
  const parts: string[] = []
  let rest = value
  const pattern = /(?<!\\)\$([^$\n]+?)(?<!\\)\$/
  while (rest) {
    const match = pattern.exec(rest)
    if (!match) { parts.push(t(rest.replace(/\\\$/g, "$"))); break }
    parts.push(t(rest.slice(0, match.index).replace(/\\\$/g, "$")))
    const math = convertLatexMathSafely(match[1]!)
    parts.push(math ? `$${math}$` : `#raw(${str(match[1]!)})`)
    rest = rest.slice(match.index + match[0].length)
  }
  return parts.join("")
}

/** Multi-paragraph text: a blank line starts a new paragraph, a single newline a line break. */
function paragraphs(value: string, rich = false): string {
  const render = rich ? entryRichText : t
  return value.split(/\n\s*\n/).map((paragraph) => paragraph.split("\n").map(render).join(" \\\n")).join("\n\n")
}

function bulletList(items: readonly string[]): string {
  if (!items.length) return ""
  return `#list(tight: true, ${items.map((item) => `[${t(item)}]`).join(", ")})`
}

function joinDot(values: readonly string[]): string {
  return values.filter(Boolean).join(" #h(0.35em)·#h(0.35em) ")
}

function link(url: string, label: string): string {
  const safe = typstWriter.url(url)
  return safe ? `#link(${str(safe)})[${t(label)}]` : t(label)
}

/** A row with the main text on the left and dates on the right. */
function headerRow(left: string, right: string): string {
  if (!right) return left
  return `#grid(columns: (1fr, auto), column-gutter: 1em, align(left)[${left}], align(right)[#text(fill: ${MUTED})[${t(right)}]])`
}

function block(body: string, extra = "", below = "0.9em"): string {
  return `#block(width: 100%, above: 0.9em, below: ${below}, breakable: true${extra})[\n#set par(spacing: 0.6em)\n${body}\n]`
}

function technologies(entry: Entry): string {
  const items = entryList(entry, "technologies")
  return items.length ? `#text(size: 0.9em, fill: ${MUTED})[${t(items.join(", "))}]` : ""
}

function positionLike(entry: Entry, title: string, organization: string, extraLine: string): string {
  const compact = entryVariantOf(entry) === "compact"
  const location = entryText(entry, "location")
  const dates = entryDateRange(entry)
  const titleText = title ? `*${t(title)}*` : ""
  const lines: string[] = []
  if (compact) {
    lines.push(headerRow(joinDot([titleText, organization ? t(organization) : "", location ? t(location) : ""]), dates))
  } else {
    lines.push(headerRow(titleText || (organization ? `*${t(organization)}*` : ""), dates))
    const sub = joinDot([title && organization ? `_${t(organization)}_` : "", location ? t(location) : ""])
    if (sub) lines.push(`#v(-0.45em)\n${sub}`)
  }
  if (extraLine) lines.push(extraLine)
  const summary = entryText(entry, "summary")
  if (summary) lines.push(paragraphs(summary))
  const bullets = bulletList(entryList(entry, "bullets"))
  if (bullets) lines.push(bullets)
  const tech = technologies(entry)
  if (tech) lines.push(tech)
  return block(lines.filter(Boolean).join("\n\n"))
}

function renderExperience(entry: Entry): string {
  return positionLike(entry, entryText(entry, "role"), entryText(entry, "organization"), "")
}

function renderEducation(entry: Entry): string {
  const degree = [entryText(entry, "degree"), entryText(entry, "field")].filter(Boolean).join(", ")
  const extra = joinDot([entryText(entry, "grade"), entryText(entry, "honors")].map(t))
  return positionLike(entry, entryText(entry, "school"), degree, extra)
}

function renderProject(entry: Entry): string {
  const name = entryText(entry, "name")
  const url = entryText(entry, "url")
  const title = name && url && typstWriter.url(url) ? `#link(${str(typstWriter.url(url)!)})[*${t(name)}*]` : name ? `*${t(name)}*` : ""
  const compact = entryVariantOf(entry) === "compact"
  const role = entryText(entry, "role")
  const lines = [headerRow(joinDot([title, role ? (compact ? t(role) : `_${t(role)}_`) : ""]), entryDateRange(entry))]
  const summary = entryText(entry, "summary")
  if (summary) lines.push(paragraphs(summary))
  const bullets = bulletList(entryList(entry, "bullets"))
  if (bullets) lines.push(bullets)
  const tech = technologies(entry)
  if (tech) lines.push(tech)
  return block(lines.filter(Boolean).join("\n\n"))
}

function renderContact(entry: Entry): string {
  const name = entryText(entry, "name")
  const headline = entryText(entry, "headline")
  const email = entryText(entry, "email")
  const details = [
    email ? link(`mailto:${email}`, email) : "",
    t(entryText(entry, "phone")),
    t(entryText(entry, "location")),
    ...entryLinks(entry).map((item) => link(item.url, item.label)),
  ].filter(Boolean)
  const nameLine = name ? `#text(size: 2em, weight: "bold")[${t(name)}]` : ""
  const headlineLine = headline ? `#text(size: 1.1em, fill: ${MUTED})[${t(headline)}]` : ""
  if (entryVariantOf(entry) === "split") {
    const left = [nameLine, headlineLine].filter(Boolean).join(" \\\n")
    const right = details.join(" \\\n")
    return block(`#grid(columns: (1fr, auto), column-gutter: 1em, align(left + bottom)[${left}], align(right + bottom)[#text(size: 0.9em)[${right}]])`, "", "1.4em")
  }
  const lines = [nameLine, headlineLine, details.length ? `#text(size: 0.9em)[${joinDot(details)}]` : ""].filter(Boolean)
  return block(`#align(center)[${lines.join(" \\\n")}]`, "", "1.4em")
}

/** Problems are numbered in document order by their own counter. */
export const ENTRY_PREAMBLE = `#let ul-problem = counter("ul-problem")`

function renderProblem(entry: Entry): string {
  const title = entryText(entry, "title")
  const question = entryText(entry, "question")
  const solution = entryText(entry, "solution")
  const header = `#ul-problem.step()#strong[Problem #context ul-problem.display("1")${title ? ` (${t(title)})` : ""}.]`
  const body = [`${header} ${question ? paragraphs(question, true) : ""}`]
  if (solution) body.push(`_Solution._ ${paragraphs(solution, true)}`)
  const boxed = entryVariantOf(entry) === "boxed"
  return block(body.join("\n\n"), boxed ? ", inset: 10pt, radius: 3pt, stroke: 0.6pt + luma(170)" : "")
}

export function renderEntry(node: TElement, _ctx: TypstRenderContext): string {
  const entry = node as unknown as Entry
  switch (entryKindOf(entry)) {
    case "experience": return renderExperience(entry)
    case "education": return renderEducation(entry)
    case "project": return renderProject(entry)
    case "contact": return renderContact(entry)
    case "problem": return renderProblem(entry)
  }
}
