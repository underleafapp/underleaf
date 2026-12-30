/// <reference path="./csl-assets.d.ts" />

import CSL from "citeproc"
import type { Cluster, CiteItem } from "citeproc"
import { isNumericCitationStyle, type CitationFormatter, type CitationGroup, type CitationOutput } from "./citation-format"
import type { BibliographyEntry, CitationStyle } from "./references"
import locale from "./csl/locales-en-US.xml?raw"

const STYLES = {
  ieee: () => import("./csl/ieee.csl?raw"),
  apa: () => import("./csl/apa.csl?raw"),
  "chicago-author-date": () => import("./csl/chicago-author-date.csl?raw"),
  mla: () => import("./csl/modern-language-association.csl?raw"),
  nature: () => import("./csl/nature.csl?raw"),
  vancouver: () => import("./csl/vancouver.csl?raw"),
  "harvard-cite-them-right": () => import("./csl/harvard-cite-them-right.csl?raw"),
  "association-for-computing-machinery": () => import("./csl/association-for-computing-machinery.csl?raw"),
  "american-physics-society": () => import("./csl/american-physics-society.csl?raw"),
  "springer-basic": () => import("./csl/springer-basic-brackets.csl?raw"),
} satisfies Record<CitationStyle, () => Promise<{ default: string }>>

const TYPES: Record<BibliographyEntry["type"], string> = {
  article: "article-journal",
  inproceedings: "paper-conference",
  book: "book",
  chapter: "chapter",
  thesis: "thesis",
  report: "report",
  web: "webpage",
  misc: "document",
}

function cslName(name: string) {
  const [family, ...given] = name.split(",")
  return given.length ? { family: family.trim(), given: given.join(",").trim() } : { literal: name }
}

function cslEntry(entry: BibliographyEntry, id: string) {
  return {
    id,
    type: TYPES[entry.type],
    title: entry.title,
    author: entry.authors?.map(cslName),
    editor: entry.editors?.map(cslName),
    ...(entry.year !== undefined ? { issued: { "date-parts": [entry.month ? [entry.year, entry.month] : [entry.year]] } } : {}),
    ...(entry.accessed ? { accessed: { "date-parts": [entry.accessed.split("-").map(Number)] } } : {}),
    "container-title": entry.venue,
    volume: entry.volume,
    issue: entry.issue,
    page: entry.pages,
    publisher: entry.publisher ?? entry.institution,
    edition: entry.edition,
    DOI: entry.doi,
    URL: entry.url,
    note: entry.note,
  }
}

const LOCATORS = { p: "page", pp: "page", ch: "chapter", sec: "section", fig: "figure", para: "paragraph", vol: "volume" } as const

function citeItem(id: string, locator?: string): CiteItem {
  if (!locator) return { id }
  const match = /^([a-z]+)\.?\s+(.+)$/i.exec(locator)
  const label = match && LOCATORS[match[1].toLowerCase() as keyof typeof LOCATORS]
  if (label) return { id, label, locator: match[2] }
  if (/^\d/.test(locator)) return { id, label: "page", locator }
  return { id, suffix: `, ${locator}` }
}

// Numeric CSL styles have no author form. Keep a short author in the prose
// and let the style render the number and locator.
function proseAuthor(entry: BibliographyEntry) {
  const names = (entry.authors ?? entry.editors ?? []).map((name) => name.split(",")[0].trim())
  if (names.length > 2) return `${names[0]} et al.`
  return names.join(" and ") || entry.title
}

function citationPlan(group: CitationGroup, index: number, ids: ReadonlyMap<string, string>, style: CitationStyle) {
  const known = group.keys.filter((key) => ids.has(key))
  const keys = [...new Set(known)]
  const items = keys.map((key) => citeItem(ids.get(key)!, key === known.at(-1) ? group.locator : undefined))
  if (!items.length) return []
  if (group.prose && isNumericCitationStyle(style)) {
    return items.map((item, at) => ({
      cluster: { citationID: `cite-${index}-${at}`, citationItems: [item], properties: { noteIndex: 0 } },
      authorKey: keys[at],
    }))
  }
  const properties: Cluster["properties"] = { noteIndex: 0 }
  if (group.prose) properties.mode = style === "mla" && !group.locator ? "author-only" : "composite"
  return [{ cluster: { citationID: `cite-${index}`, citationItems: items, properties }, authorKey: undefined }]
}

export async function createCitationFormatter(style: CitationStyle): Promise<CitationFormatter> {
  const { default: xml } = await STYLES[style]()
  // The structure changes when typing around an inline citation. The processor
  // should only rerun when the ordered citations or the entries they use change.
  const recent = new Map<string, CitationOutput>()
  return (entries, groups) => {
    // The processor uses object dictionaries internally. Give it our own IDs
    // so any valid document key, including "constructor", remains just data.
    const keys = [...new Set(groups.flatMap(({ keys }) => keys))].filter((key) => entries.has(key))
    if (!keys.length) return { labels: groups.map(() => ""), bibliography: [] }
    const cacheKey = JSON.stringify([groups, keys.map((key) => entries.get(key))])
    const cached = recent.get(cacheKey)
    if (cached) return cached
    const ids = new Map(keys.map((key, index) => [key, `item-${index}`]))
    const items = new Map(keys.map((key) => [ids.get(key)!, cslEntry(entries.get(key)!, ids.get(key)!)]))
    const entryKeys = new Map([...ids].map(([key, id]) => [id, key]))
    const engine = new CSL.Engine({
      retrieveLocale: () => locale,
      retrieveItem: (id) => items.get(id)!,
    }, xml, "en-US", true)
    engine.opt.development_extensions.wrap_url_and_doi = true
    const planned = groups.map((group, index) => citationPlan(group, index, ids, style))
    const clusters = planned.flatMap((group) => group.map(({ cluster }) => cluster))
    const rendered = new Map(engine.rebuildProcessorState(clusters, "text").map(([id, , label]) => [id, label]))
    const bib = engine.makeBibliography()
    const output = {
      labels: planned.map((group) => group.map(({ cluster, authorKey }) => {
        const label = rendered.get(cluster.citationID) ?? ""
        return authorKey ? `${proseAuthor(entries.get(authorKey)!)} ${label.trimStart()}` : label
      }).join("; ")),
      bibliography: bib ? bib[1].map((html, index) => ({ key: entryKeys.get(bib[0].entry_ids[index][0])!, html })) : [],
    }
    if (recent.size >= 4) recent.delete(recent.keys().next().value!)
    recent.set(cacheKey, output)
    return output
  }
}
