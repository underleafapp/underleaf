import type { BibliographyEntry, CitationStyle } from "./references"

/**
 * Short in-text form of a citation, shaped like the CSL output Typst renders
 * for each style. Numeric styles must match the PDF exactly (numbers come
 * from order of first citation); author-date forms are close approximations
 * of the CSL output, good enough to recognize a source in the editor.
 */

export const NUMERIC_CITATION_STYLES: ReadonlySet<CitationStyle> = new Set([
  "ieee", "vancouver", "nature", "american-physics-society", "association-for-computing-machinery", "springer-basic",
])

export function isNumericCitationStyle(style: CitationStyle): boolean {
  return NUMERIC_CITATION_STYLES.has(style)
}

/** `1, 2, 4–6`: runs of three or more consecutive numbers collapse, as in CSL. */
function collapse(numbers: readonly number[]): string {
  const parts: string[] = []
  for (let index = 0; index < numbers.length;) {
    let end = index
    while (end + 1 < numbers.length && numbers[end + 1] === numbers[end] + 1) end += 1
    if (end - index >= 2) parts.push(`${numbers[index]}–${numbers[end]}`)
    else for (let at = index; at <= end; at += 1) parts.push(String(numbers[at]))
    index = end + 1
  }
  return parts.join(", ")
}

export interface NumericCitationPart {
  number: number
  /** Locator, attached to the last key written in the citation. */
  locator?: string
}

/** The grouped numeric citation, e.g. `[1], [2, p. 4]` (IEEE) or `(1–3)` (Vancouver). */
export function formatNumericCitation(style: CitationStyle, parts: readonly NumericCitationPart[]): string {
  const sorted = [...new Map(parts.map((part) => [part.number, part])).values()].sort((a, b) => a.number - b.number)
  const numbers = sorted.map((part) => part.number)
  const located = sorted.find((part) => part.locator)
  switch (style) {
    case "ieee":
      return sorted.map((part) => `[${part.number}${part.locator ? `, ${part.locator}` : ""}]`).join(", ")
    case "association-for-computing-machinery":
      // ACM writes the pinpoint as `[3:p. 4]`.
      return `[${collapse(numbers)}${located ? `:${located.locator}` : ""}]`
    case "vancouver":
      return `(${collapse(numbers)})`
    case "nature":
      return collapse(numbers).replace(/, /g, ",")
    default:
      // APS and Springer drop the locator from the in-text mark.
      return `[${collapse(numbers)}]`
  }
}

function family(name: string): string {
  return name.split(",")[0].trim()
}

function authorsShort(entry: BibliographyEntry, style: CitationStyle): string {
  const names = (entry.authors?.length ? entry.authors : entry.editors ?? []).map(family)
  if (names.length === 0) return entry.title.length > 40 ? `${entry.title.slice(0, 40)}…` : entry.title
  if (names.length === 1) return names[0]
  if (names.length === 2) return names.join(style === "apa" ? " & " : " and ")
  if (names.length === 3 && style === "harvard-cite-them-right") return `${names[0]}, ${names[1]} and ${names[2]}`
  return `${names[0]} et al.`
}

/** `Smith et al., 2020`, `Smith 2020` or `Smith`, depending on the style. */
function authorDateShort(entry: BibliographyEntry, style: CitationStyle, locator?: string): string {
  const author = authorsShort(entry, style)
  const year = entry.year === undefined ? "n.d." : String(entry.year)
  if (style === "mla") return [author, locator].filter(Boolean).join(", ")
  const head = style === "chicago-author-date" ? `${author} ${year}` : `${author}, ${year}`
  return locator ? `${head}, ${locator}` : head
}

/** `(Smith, 2020; Lee, 2019, p. 4)`, ordered as the style orders its groups. */
export function formatAuthorDateCitation(style: CitationStyle, parts: readonly { entry: BibliographyEntry; locator?: string }[]): string {
  const ordered = [...parts]
  if (style === "apa") ordered.sort((a, b) => family(a.entry.authors?.[0] ?? a.entry.title).localeCompare(family(b.entry.authors?.[0] ?? b.entry.title)))
  if (style === "harvard-cite-them-right") ordered.sort((a, b) => (a.entry.year ?? 0) - (b.entry.year ?? 0))
  return `(${ordered.map((part) => authorDateShort(part.entry, style, part.locator)).join("; ")})`
}

/** Prose form: `Smith et al. [3]` for numeric styles, `Smith et al. (2020)` otherwise. */
export function formatProseCitation(style: CitationStyle, parts: readonly { entry: BibliographyEntry; number?: number; locator?: string }[]): string {
  return parts.map((part) => {
    const author = authorsShort(part.entry, style)
    if (part.number !== undefined) return `${author} ${formatNumericCitation(style, [{ number: part.number, ...(part.locator ? { locator: part.locator } : {}) }])}`
    if (style === "mla") return part.locator ? `${author} (${part.locator})` : author
    return `${author} (${part.entry.year ?? "n.d."}${part.locator ? `, ${part.locator}` : ""})`
  }).join("; ")
}
