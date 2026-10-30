import { frontMatterHasContent, type FrontMatter } from "@underleaf/document-core/front-matter"
import { typstWriter } from "./typst-writer"

/**
 * Typst for `publishing.frontMatter`: title, subtitle, authors with
 * superscript affiliation marks, the affiliation list, contact lines,
 * abstract and keywords. Every value goes through `typstWriter`.
 *
 * It prints inline at the start of the body (the cover page stays a separate
 * full page). In two-column templates it floats across both columns.
 */

const text = (value: string) => typstWriter.text(value)

function paragraphs(value: string): string[] {
  return value.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean)
}

/** Author names for a cover page: "A, B and C". */
export function frontMatterAuthorNames(frontMatter: FrontMatter): string {
  const names = (frontMatter.authors ?? []).map((author) => author.name)
  if (names.length <= 1) return names.join("")
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

/**
 * The cover page is a separate full page and front matter prints inline at the
 * start of the body, so there is one source of truth for the title block: a
 * cover field left empty falls back to the front matter's value.
 */
export function withFrontMatterDefaults<T extends { title?: string; author?: string; subject?: string; date?: string }>(cover: T | undefined, frontMatter: FrontMatter | undefined): T | undefined {
  if (!cover || !frontMatter) return cover
  const merged: T = { ...cover }
  const fill = (key: "title" | "author" | "subject" | "date", value: string | undefined) => {
    if (!merged[key]?.trim() && value?.trim()) (merged as Record<string, unknown>)[key] = value.trim()
  }
  fill("title", frontMatter.title)
  fill("author", frontMatterAuthorNames(frontMatter))
  fill("subject", frontMatter.subtitle)
  fill("date", frontMatter.date)
  return merged
}

export function renderFrontMatter(frontMatter: FrontMatter | undefined, publishing?: Record<string, unknown>): string {
  const options = { spanColumns: publishing?.columns === 2 }
  if (!frontMatter || !frontMatterHasContent(frontMatter)) return ""
  const parts: string[] = []
  const title = frontMatter.title?.trim()
  const subtitle = frontMatter.subtitle?.trim()
  const authors = frontMatter.authors ?? []
  const affiliations = frontMatter.affiliations ?? []

  if (title) parts.push(`#block(above: 0pt, below: 0.7em)[#text(size: 1.7em, weight: "bold")[${text(title)}]]`)
  if (subtitle) parts.push(`#block(above: 0pt, below: 0.7em)[#text(size: 1.2em)[${text(subtitle)}]]`)

  if (authors.length > 0) {
    const names = authors.map((author) => {
      const marks = [
        ...(author.affiliations ?? []).filter((index) => index < affiliations.length).map((index) => String(index + 1)),
        ...(author.corresponding ? ["\\*"] : []),
      ]
      return `${text(author.name)}${marks.length ? `#super[${marks.join(",")}];` : ""}`
    })
    parts.push(`#block(above: 0pt, below: 0.6em)[${names.join(`#h(1em)`)}]`)
  }

  if (affiliations.length > 0) {
    const lines = affiliations.map((line, index) => `#super[${index + 1}];${text(line)}`)
    parts.push(`#block(above: 0pt, below: 0.6em)[#text(size: 0.9em)[${lines.join(" \\ ")}]]`)
  }

  const contacts = authors.flatMap((author) => {
    const bits = [author.email ? text(author.email) : "", author.orcid ? `ORCID #link("https://orcid.org/${typstWriter.string(author.orcid)}")[${text(author.orcid)}];` : ""].filter(Boolean)
    if (bits.length === 0) return []
    return [`${author.corresponding ? "\\*" : ""}${text(author.name)}: ${bits.join(", ")}`]
  })
  if (contacts.length > 0) parts.push(`#block(above: 0pt, below: 0.6em)[#text(size: 0.85em)[${contacts.join(" \\ ")}]]`)

  if (frontMatter.date?.trim()) parts.push(`#block(above: 0pt, below: 0.6em)[#text(size: 0.9em)[${text(frontMatter.date.trim())}]]`)

  const header = parts.length > 0 ? `#align(center)[\n  ${parts.join("\n  ")}\n]` : ""
  const abstract = paragraphs(frontMatter.abstract ?? "")
  const abstractBlock = abstract.length > 0
    ? `#block(width: 100%, above: 0.8em, below: 0.8em, inset: (x: ${options.spanColumns ? "0pt" : "1.5em"}))[\n  #set par(justify: true)\n  #text(size: 0.92em)[#strong[Abstract.] ${abstract.map(text).join("\n\n  ")}]\n]`
    : ""
  const keywords = frontMatter.keywords?.length
    ? `#block(width: 100%, above: 0.4em, below: 1.2em, inset: (x: ${options.spanColumns ? "0pt" : "1.5em"}))[#text(size: 0.92em)[#strong[Keywords:] ${frontMatter.keywords.map(text).join(", ")}]]`
    : ""
  const body = [header, abstractBlock, keywords].filter(Boolean).join("\n")
  if (!options.spanColumns) return body
  // A parent-scoped float spans every column of the page.
  return `#place(top + center, scope: "parent", float: true, clearance: 1.2em)[\n#block(width: 100%)[\n${body}\n]\n]`
}
