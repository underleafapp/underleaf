import type { BibliographyEntry } from "@underleaf/document-core/references"

type HayagrivaEntry = Record<string, unknown>

function date(entry: BibliographyEntry): string | number | undefined {
  if (entry.year === undefined) return undefined
  return entry.month === undefined ? entry.year : `${entry.year}-${String(entry.month).padStart(2, "0")}`
}

function compact(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined))
}

/**
 * Map the Underleaf entry vocabulary onto Hayagriva, Typst's native
 * bibliography format. The container (journal, proceedings, book) becomes
 * Hayagriva's `parent`, which is what citation styles format as the venue.
 */
function toHayagrivaEntry(entry: BibliographyEntry): HayagrivaEntry {
  const common = compact({
    title: entry.title,
    author: entry.authors,
    editor: entry.type === "chapter" ? undefined : entry.editors,
    date: date(entry),
    doi: entry.doi,
    url: entry.url === undefined ? undefined : compact({ value: entry.url, date: entry.accessed }),
    note: entry.note,
    "page-range": entry.pages?.replace(/\s*[-–]\s*/, "-"),
  })
  switch (entry.type) {
    case "article":
      return { type: "article", ...common, parent: compact({ type: "periodical", title: entry.venue, volume: entry.volume, issue: entry.issue, publisher: entry.publisher }) }
    case "inproceedings":
      return { type: "article", ...common, parent: compact({ type: "proceedings", title: entry.venue, volume: entry.volume, publisher: entry.publisher }) }
    case "chapter":
      return { type: "chapter", ...common, parent: compact({ type: "book", title: entry.venue, editor: entry.editors, publisher: entry.publisher, edition: entry.edition, volume: entry.volume }) }
    case "book":
      return compact({ type: "book", ...common, publisher: entry.publisher, edition: entry.edition, volume: entry.volume })
    case "thesis":
      return compact({ type: "thesis", ...common, organization: entry.institution })
    case "report":
      return compact({ type: "report", ...common, organization: entry.institution, number: entry.issue, publisher: entry.publisher })
    case "web":
      return compact({ type: "web", ...common, parent: entry.venue ? { type: "web", title: entry.venue } : undefined })
    case "misc":
      return compact({ type: "misc", ...common, publisher: entry.publisher, organization: entry.institution })
  }
}

/**
 * Hayagriva YAML is a superset of JSON, so JSON keeps escaping exact, with one
 * gap: YAML rejects DEL, C1 controls, U+FFFE/U+FFFF and lone surrogates, and a
 * parse failure silently drops the whole bibliography. Escape the first group
 * (YAML understands \uXXXX) and replace unpaired surrogates, which no escape
 * can express.
 */
export function hayagrivaSource(entries: readonly BibliographyEntry[]): string {
  const wellFormed = (_key: string, value: unknown) => typeof value === "string" ? value.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd") : value
  return JSON.stringify(Object.fromEntries(entries.map((entry) => [entry.key, toHayagrivaEntry(entry)])), wellFormed)
    .replace(/[\u007f-\u009f\ufffe\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`)
}
