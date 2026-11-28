import { parseBibtex } from "./bibtex"
import type { BibliographyEntry } from "./references"

/**
 * BibliographyEntry[] → BibTeX, the inverse of `parseBibtex`. The writer is
 * only trusted when the text parses back to exactly the same entries, so
 * callers use `serializeBibtexExact` and fall back to JSON when it is null.
 */

const BIBTEX_TYPE: Readonly<Record<BibliographyEntry["type"], string>> = {
  article: "article",
  inproceedings: "inproceedings",
  book: "book",
  chapter: "incollection",
  thesis: "phdthesis",
  report: "techreport",
  misc: "misc",
  web: "online",
}
const VENUE_FIELD: Readonly<Record<BibliographyEntry["type"], string>> = {
  article: "journal",
  inproceedings: "booktitle",
  chapter: "booktitle",
  book: "howpublished",
  thesis: "howpublished",
  report: "howpublished",
  misc: "howpublished",
  web: "howpublished",
}

function value(text: string): string {
  return `{${text.replace(/\\/g, "\\textbackslash{}").replace(/([{}&%$#_])/g, "\\$1")}}`
}

function name(entryName: string): string {
  return entryName.includes(",") ? entryName : `{${entryName}}`
}

export function serializeBibtex(entries: readonly BibliographyEntry[]): string {
  return entries.map((entry) => {
    const fields: Array<[string, string]> = []
    const add = (field: string, text: string | number | undefined, raw = false, braced = false) => {
      if (text !== undefined) fields.push([field, braced ? `{${text}}` : raw ? String(text) : value(String(text))])
    }
    add("author", entry.authors?.map(name).join(" and "), true, true)
    add("editor", entry.editors?.map(name).join(" and "), true, true)
    add("title", entry.title)
    add(VENUE_FIELD[entry.type], entry.venue)
    add("year", entry.year, true)
    add("month", entry.month, true)
    add("volume", entry.volume)
    add("number", entry.issue)
    add("pages", entry.pages)
    add("publisher", entry.publisher)
    add("institution", entry.institution)
    add("edition", entry.edition)
    add("doi", entry.doi)
    add("url", entry.url)
    add("urldate", entry.accessed)
    add("note", entry.note)
    const body = fields.map(([field, text]) => `  ${field} = ${text}`).join(",\n")
    return `@${BIBTEX_TYPE[entry.type]}{${entry.key},\n${body}\n}`
  }).join("\n\n")
}

function stable(entry: BibliographyEntry): string {
  return JSON.stringify(Object.entries(entry).sort(([a], [b]) => a < b ? -1 : 1))
}

function sameEntries(left: readonly BibliographyEntry[], right: readonly BibliographyEntry[]): boolean {
  return left.length === right.length && left.every((entry, index) => stable(entry) === stable(right[index]!))
}

/** Serialized BibTeX that parses back to exactly `entries`, or null. */
export function serializeBibtexExact(entries: readonly BibliographyEntry[]): string | null {
  if (entries.length === 0) return null
  const text = serializeBibtex(entries)
  const parsed = parseBibtex(text)
  if (parsed.diagnostics.some((diagnostic) => diagnostic.severity === "error")) return null
  return sameEntries(parsed.entries, entries) ? text : null
}
