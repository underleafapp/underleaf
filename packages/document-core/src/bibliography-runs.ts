import type { BibliographyEntry } from "./references"

/**
 * Shared building blocks for the reference-list styles in
 * `bibliography-format.ts`: names, runs with CSL-like punctuation, links.
 * Output is runs, not HTML, so each renderer escapes and styles them itself.
 */

export interface BibliographyRun {
  text: string
  italic?: boolean
  /** A DOI or URL the run links to. */
  href?: string
}

export interface FormattedBibliographyItem {
  key: string
  /** `[1]`, `1.` or undefined for author-date styles. */
  label?: string
  runs: BibliographyRun[]
}

export interface Name { family: string; given: string }

export function parseName(raw: string): Name {
  const comma = raw.indexOf(",")
  if (comma >= 0) return { family: raw.slice(0, comma).trim(), given: raw.slice(comma + 1).trim() }
  const parts = raw.trim().split(/\s+/)
  // "Ada Lovelace" without a comma: the last word is the family name. One word is an organization.
  return parts.length > 1 ? { family: parts[parts.length - 1], given: parts.slice(0, -1).join(" ") } : { family: raw.trim(), given: "" }
}

/** "Alice Beth" → "A. B."; "Jean-Paul" → "J.-P."; `compact` gives "AB" (Vancouver, Springer). */
export function initials(given: string, compact = false): string {
  const words = given.split(/\s+/).filter(Boolean)
  const parts = words.map((word) => word.split("-").map((piece) => {
    const letter = piece.match(/\p{L}/u)?.[0] ?? ""
    return compact ? letter.toUpperCase() : letter ? `${letter.toUpperCase()}.` : ""
  }).join(compact ? "" : "-"))
  return parts.join(compact ? "" : " ")
}

export type NameForm = "initials-first" | "family-initials" | "family-compact" | "family-given" | "given-family"

export function formatName(raw: string, form: NameForm): string {
  const { family, given } = parseName(raw)
  if (!given) return family
  switch (form) {
    case "initials-first": return `${initials(given)} ${family}`
    case "family-initials": return `${family}, ${initials(given)}`
    case "family-compact": return `${family} ${initials(given, true)}`
    case "family-given": return `${family}, ${given}`
    case "given-family": return `${given} ${family}`
  }
}

export interface NameListStyle {
  form: NameForm
  /** Form of names after the first (MLA and Chicago invert only the first). */
  restForm?: NameForm
  separator: string
  /** Before the last name: ", and ", " & ", ", ". */
  last: string
  /** Separator when there are exactly two names. */
  two?: string
  /** More names than this collapse to the first `keep` and "et al.". */
  max: number
  keep: number
  etAl: string
}

export function nameList(names: readonly string[], style: NameListStyle): string {
  const formatted = names.map((name, index) => formatName(name, index === 0 ? style.form : style.restForm ?? style.form))
  if (formatted.length > style.max) return `${formatted.slice(0, style.keep).join(style.separator)}${style.etAl}`
  if (formatted.length === 1) return formatted[0]
  if (formatted.length === 2 && style.two !== undefined) return formatted.join(style.two)
  return `${formatted.slice(0, -1).join(style.separator)}${style.last}${formatted[formatted.length - 1]}`
}

export const MONTHS = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "Jun.", "Jul.", "Aug.", "Sep.", "Oct.", "Nov.", "Dec."]
export const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

export function pageRange(pages: string): string {
  return pages.replace(/\s*[-–]\s*/, "–")
}

export function doiUrl(doi: string): string {
  return `https://doi.org/${doi}`
}

export function endsWithPunctuation(text: string): boolean {
  return /[.?!]$/.test(text.trim())
}

/** Builds runs with CSL-like delimiter handling: no doubled periods, no empty parts. */
export class Runs {
  readonly runs: BibliographyRun[] = []
  push(text: string | undefined, options: Omit<BibliographyRun, "text"> = {}): this {
    if (!text) return this
    const last = this.runs[this.runs.length - 1]
    // ". " after a part that already ends in "." or "?" drops the period.
    if (last && /^[.]/.test(text) && endsWithPunctuation(last.text)) text = text.slice(1)
    if (!text) return this
    if (last && !last.italic && !last.href && !options.italic && !options.href && last.text !== "") last.text += text
    else this.runs.push({ text, ...options })
    return this
  }
  end(): BibliographyRun[] {
    for (const run of this.runs) if (!run.href) run.text = run.text.replace(/ {2,}/g, " ").replace(/ ([.,])/g, "$1")
    while (this.runs.length && !this.runs[0].href && !this.runs[0].text.trim()) this.runs.shift()
    if (this.runs[0] && !this.runs[0].href) this.runs[0].text = this.runs[0].text.replace(/^[\s.]+/, "")
    const tail = this.runs[this.runs.length - 1]
    if (tail && !tail.href) tail.text = tail.text.trimEnd()
    const last = this.runs[this.runs.length - 1]
    if (last && !endsWithPunctuation(last.text) && !last.href) this.push(".")
    return this.runs
  }
}

export function authorsOf(entry: BibliographyEntry): readonly string[] | undefined {
  return entry.authors?.length ? entry.authors : undefined
}

export function editorsOf(entry: BibliographyEntry): readonly string[] | undefined {
  return entry.editors?.length ? entry.editors : undefined
}

export function yearText(entry: BibliographyEntry): string {
  return entry.year === undefined ? "n.d." : String(entry.year)
}

export function link(entry: BibliographyEntry): { text: string; href: string } | undefined {
  if (entry.doi) return { text: doiUrl(entry.doi), href: doiUrl(entry.doi) }
  if (entry.url) return { text: entry.url, href: entry.url }
  return undefined
}

export function thesisKind(entry: BibliographyEntry): string {
  return /master|m\.?s\.?c?\b/i.test(entry.note ?? "") ? "Master's thesis" : "PhD thesis"
}
