import type { BibliographyEntry, CitationStyle } from "./references"
import { isNumericCitationStyle } from "./citation-format"
import { MONTHS, MONTHS_LONG, Runs, authorsOf, doiUrl, editorsOf, formatName, link, nameList, pageRange, parseName, thesisKind, yearText } from "./bibliography-runs"
import type { BibliographyRun, FormattedBibliographyItem, NameListStyle } from "./bibliography-runs"

export type { BibliographyRun, FormattedBibliographyItem } from "./bibliography-runs"

/**
 * Reference lists in each supported citation style, shaped like the CSL
 * output Typst printed (Hayagriva's styles). Close approximations: every
 * field an entry has appears, in the style's order, with its punctuation,
 * name form and emphasis. Output is runs, so each renderer escapes and styles
 * them itself.
 */

// --- Numeric styles ------------------------------------------------------

const IEEE_NAMES: NameListStyle = { form: "initials-first", separator: ", ", last: ", and ", two: " and ", max: 6, keep: 1, etAl: " et al." }

function ieee(entry: BibliographyEntry): BibliographyRun[] {
  const r = new Runs()
  const authors = authorsOf(entry) ?? editorsOf(entry)
  if (authors) r.push(nameList(authors, IEEE_NAMES)).push(authors === entry.editors && !entry.authors?.length ? (authors.length > 1 ? ", Eds." : ", Ed.") : "").push(", ")
  const date = entry.year === undefined ? "" : `${entry.month ? `${MONTHS[entry.month - 1]} ` : ""}${entry.year}`
  switch (entry.type) {
    case "article":
      r.push(`“${entry.title},” `)
      r.push(entry.venue, { italic: true })
      r.push([entry.volume && `vol. ${entry.volume}`, entry.issue && `no. ${entry.issue}`, entry.pages && `pp. ${pageRange(entry.pages)}`, date].filter(Boolean).map((part) => `, ${part}`).join(""))
      break
    case "inproceedings":
      r.push(`“${entry.title},” in `)
      r.push(entry.venue ?? "Proceedings", { italic: true })
      r.push([entry.publisher, date, entry.pages && `pp. ${pageRange(entry.pages)}`].filter(Boolean).map((part) => `, ${part}`).join(""))
      break
    case "chapter":
      r.push(`“${entry.title},” in `)
      r.push(entry.venue, { italic: true })
      if (editorsOf(entry)) r.push(`, ${nameList(entry.editors!, IEEE_NAMES)}, ${entry.editors!.length > 1 ? "Eds." : "Ed."}`)
      r.push([entry.publisher, date, entry.pages && `pp. ${pageRange(entry.pages)}`].filter(Boolean).map((part) => `, ${part}`).join(""))
      break
    case "book":
      r.push(entry.title, { italic: true })
      r.push([entry.edition && `${entry.edition} ed.`, entry.publisher, date].filter(Boolean).map((part) => `, ${part}`).join(""))
      break
    case "thesis":
      r.push(`“${entry.title},” ${thesisKind(entry)}`)
      r.push([entry.institution, date].filter(Boolean).map((part) => `, ${part}`).join(""))
      break
    case "report":
      r.push(`“${entry.title},” `)
      r.push([entry.institution ?? entry.publisher, entry.issue ? `Tech. Rep. ${entry.issue}` : "Tech. Rep.", date].filter(Boolean).join(", "))
      break
    default:
      r.push(`“${entry.title},” `)
      r.push([entry.venue, entry.publisher ?? entry.institution, date].filter(Boolean).join(", "))
  }
  r.push(".")
  if (entry.doi) r.push(" doi: ").push(entry.doi, { href: doiUrl(entry.doi) }).push(".")
  else if (entry.url) {
    r.push(entry.accessed ? ` Accessed: ${entry.accessed}. [Online]. Available: ` : " [Online]. Available: ")
    r.push(entry.url, { href: entry.url })
  }
  if (entry.note && entry.type !== "thesis") r.push(` ${entry.note}`)
  return r.end()
}

const VANCOUVER_NAMES: NameListStyle = { form: "family-compact", separator: ", ", last: ", ", max: 6, keep: 6, etAl: ", et al." }

function vancouver(entry: BibliographyEntry, springer = false): BibliographyRun[] {
  const r = new Runs()
  const names: NameListStyle = springer ? { ...VANCOUVER_NAMES, max: 3, keep: 3 } : VANCOUVER_NAMES
  const authors = authorsOf(entry) ?? editorsOf(entry)
  if (authors) r.push(nameList(authors, names)).push(!entry.authors?.length ? (springer ? ` (${authors.length > 1 ? "eds" : "ed"})` : ", editors") : "")
  if (springer) {
    if (authors) r.push(` (${yearText(entry)}) `)
    r.push(entry.type === "book" ? undefined : entry.title)
    if (entry.type === "book") r.push(entry.title, { italic: true })
    r.push(authors ? ". " : ` (${yearText(entry)}). `)
    if (!authors && entry.type === "web") r.push(entry.venue)
    if (entry.type === "article") r.push(entry.venue).push(entry.volume ? ` ${entry.volume}` : "").push(entry.issue ? `(${entry.issue})` : "").push(entry.pages ? `:${pageRange(entry.pages)}` : "")
    else if (entry.type === "inproceedings" || entry.type === "chapter") r.push(`In: ${[editorsOf(entry) && entry.type === "chapter" ? `${nameList(entry.editors!, names)} (${entry.editors!.length > 1 ? "eds" : "ed"})` : undefined].filter(Boolean).join("")}${entry.type === "chapter" && editorsOf(entry) ? " " : ""}`).push(entry.venue).push([entry.publisher, entry.pages && `pp ${pageRange(entry.pages)}`].filter(Boolean).map((part) => `, ${part}`).join(""))
    else r.push([entry.type === "thesis" ? `${thesisKind(entry)}, ${entry.institution ?? ""}`.replace(/, $/, "") : entry.institution, entry.publisher].filter(Boolean).join(", "))
    const target = link(entry)
    if (target) r.push(". ").push(target.text, { href: target.href })
    return r.end()
  }
  r.push(". ")
  switch (entry.type) {
    case "article":
      r.push(entry.title).push(". ").push(entry.venue).push(". ")
      r.push(`${yearText(entry)}${entry.volume ? `;${entry.volume}` : ""}${entry.issue ? `(${entry.issue})` : ""}${entry.pages ? `:${pageRange(entry.pages)}` : ""}`)
      break
    case "inproceedings":
    case "chapter":
      r.push(entry.title).push(". In: ")
      if (entry.type === "chapter" && editorsOf(entry)) r.push(`${nameList(entry.editors!, names)}, editors. `)
      r.push(entry.venue ?? "Proceedings").push(". ").push([entry.publisher, yearText(entry)].filter(Boolean).join("; ")).push(entry.pages ? `. p. ${pageRange(entry.pages)}` : "")
      break
    case "book":
      r.push(entry.title).push(". ").push(entry.edition ? `${entry.edition} ed. ` : "").push([entry.publisher, yearText(entry)].filter(Boolean).join("; "))
      break
    case "thesis":
      r.push(`${entry.title} [${thesisKind(entry).replace("PhD thesis", "dissertation")}]. `).push([entry.institution, yearText(entry)].filter(Boolean).join("; "))
      break
    default:
      r.push(entry.title).push(". ").push([entry.venue, entry.institution ?? entry.publisher, yearText(entry)].filter(Boolean).join("; "))
  }
  r.push(".")
  if (entry.doi) r.push(" doi:").push(entry.doi, { href: doiUrl(entry.doi) })
  else if (entry.url) r.push(entry.accessed ? ` [cited ${entry.accessed}]. Available from: ` : " Available from: ").push(entry.url, { href: entry.url })
  return r.end()
}

const NATURE_NAMES: NameListStyle = { form: "family-initials", separator: ", ", last: " & ", max: 5, keep: 1, etAl: " et al." }

function nature(entry: BibliographyEntry): BibliographyRun[] {
  const r = new Runs()
  const authors = authorsOf(entry) ?? editorsOf(entry)
  if (authors) r.push(nameList(authors, NATURE_NAMES)).push(" ")
  if (entry.type === "book") r.push(entry.title, { italic: true })
  else r.push(entry.title).push(". ")
  if (entry.type === "article") {
    r.push(entry.venue, { italic: true })
    if (entry.volume) r.push(" ").push(entry.volume, { italic: false }).push(",")
    r.push(entry.pages ? ` ${pageRange(entry.pages)}` : "")
  } else if (entry.type === "inproceedings" || entry.type === "chapter") {
    r.push("in ").push(entry.venue ?? "Proceedings", { italic: true }).push(entry.pages ? ` ${pageRange(entry.pages)}` : "")
  } else {
    r.push([entry.type === "thesis" ? thesisKind(entry) : undefined, entry.institution, entry.venue && entry.type !== "book" ? entry.venue : undefined].filter(Boolean).join(", "))
  }
  const inParens = [entry.type === "article" ? undefined : entry.publisher, String(entry.year ?? "n.d.")].filter(Boolean).join(", ")
  r.push(` (${inParens}).`)
  if (entry.doi) r.push(" ").push(doiUrl(entry.doi), { href: doiUrl(entry.doi) })
  else if (entry.url) r.push(" ").push(entry.url, { href: entry.url })
  return r.end()
}

const APS_NAMES: NameListStyle = { form: "initials-first", separator: ", ", last: ", and ", two: " and ", max: 10, keep: 1, etAl: " et al." }

function aps(entry: BibliographyEntry): BibliographyRun[] {
  const r = new Runs()
  const authors = authorsOf(entry) ?? editorsOf(entry)
  if (authors) r.push(nameList(authors, APS_NAMES)).push(", ")
  if (entry.type === "article") {
    r.push(entry.title).push(", ")
    r.push(entry.venue, { italic: true })
    r.push(entry.volume ? ` ${entry.volume}` : "").push(entry.pages ? `, ${pageRange(entry.pages).split("–")[0]}` : "").push(` (${yearText(entry)})`)
  } else if (entry.type === "book") {
    r.push(entry.title, { italic: true }).push(` (${[entry.publisher, yearText(entry)].filter(Boolean).join(", ")})`)
  } else if (entry.type === "inproceedings" || entry.type === "chapter") {
    r.push(entry.title).push(", in ").push(entry.venue ?? "Proceedings", { italic: true }).push(` (${[entry.publisher, yearText(entry)].filter(Boolean).join(", ")})`).push(entry.pages ? `, pp. ${pageRange(entry.pages)}` : "")
  } else {
    r.push(entry.title).push(", ").push([entry.type === "thesis" ? thesisKind(entry) : undefined, entry.institution ?? entry.publisher, yearText(entry)].filter(Boolean).join(", "))
  }
  r.push(".")
  if (entry.type === "web" && entry.url) r.push(" ").push(entry.url, { href: entry.url })
  return r.end()
}

const ACM_NAMES: NameListStyle = { form: "given-family", separator: ", ", last: ", and ", two: " and ", max: 10, keep: 10, etAl: " et al." }

function acm(entry: BibliographyEntry): BibliographyRun[] {
  const r = new Runs()
  const authors = authorsOf(entry) ?? editorsOf(entry)
  if (authors) r.push(nameList(authors, ACM_NAMES)).push(!entry.authors?.length ? " (Eds.)" : "").push(". ")
  r.push(`${yearText(entry)}. `)
  if (entry.type === "book") r.push(entry.title, { italic: true }).push(". ").push(entry.publisher)
  else {
    r.push(entry.title).push(". ")
    if (entry.type === "article") {
      r.push(entry.venue, { italic: true })
      r.push(entry.volume ? ` ${entry.volume}` : "").push(entry.issue ? `, ${entry.issue}` : "")
      if (entry.month || entry.year) r.push(` (${[entry.month ? MONTHS_LONG[entry.month - 1].slice(0, 3) + (entry.month === 5 ? "" : ".") : undefined, entry.year].filter(Boolean).join(" ")})`)
      r.push(entry.pages ? `, ${pageRange(entry.pages)}` : "")
    } else if (entry.type === "inproceedings" || entry.type === "chapter") {
      r.push("In ").push(entry.venue ?? "Proceedings", { italic: true }).push([entry.publisher, entry.pages && pageRange(entry.pages)].filter(Boolean).map((part) => `, ${part}`).join(""))
    } else r.push([entry.type === "thesis" ? thesisKind(entry).replace("PhD thesis", "Ph. D. Dissertation") : entry.venue, entry.institution ?? entry.publisher].filter(Boolean).join(". "))
  }
  r.push(".")
  const target = link(entry)
  if (target) r.push(" ").push(target.text, { href: target.href })
  return r.end()
}

// --- Author-date styles ---------------------------------------------------

const APA_NAMES: NameListStyle = { form: "family-initials", separator: ", ", last: ", & ", two: ", & ", max: 20, keep: 19, etAl: ", … " }

function apa(entry: BibliographyEntry): BibliographyRun[] {
  const r = new Runs()
  const authors = authorsOf(entry) ?? editorsOf(entry)
  if (authors) r.push(nameList(authors, APA_NAMES)).push(!entry.authors?.length ? (authors.length > 1 ? " (Eds.)" : " (Ed.)") : "").push(" ")
  else r.push(entry.title, { italic: entry.type === "book" }).push(" ")
  r.push(`(${yearText(entry)}${entry.type === "web" && entry.month ? `, ${MONTHS_LONG[entry.month - 1]}` : ""}). `)
  if (authors) {
    if (entry.type === "book" || entry.type === "thesis" || entry.type === "report" || entry.type === "web") r.push(entry.title, { italic: true })
    else r.push(entry.title)
    r.push(entry.type === "book" && entry.edition ? ` (${entry.edition} ed.)` : "").push(". ")
  }
  switch (entry.type) {
    case "article":
      r.push(entry.venue, { italic: true })
      if (entry.volume) r.push(", ").push(entry.volume, { italic: true })
      r.push(entry.issue ? `(${entry.issue})` : "").push(entry.pages ? `, ${pageRange(entry.pages)}` : "").push(".")
      break
    case "inproceedings":
    case "chapter":
      r.push("In ").push(entry.type === "chapter" && editorsOf(entry) ? `${nameList(entry.editors!, { ...APA_NAMES, form: "initials-first" })} (${entry.editors!.length > 1 ? "Eds." : "Ed."}), ` : "")
      r.push(entry.venue ?? "Proceedings", { italic: true }).push(entry.pages ? ` (pp. ${pageRange(entry.pages)})` : "").push(". ").push(entry.publisher).push(entry.publisher ? "." : "")
      break
    case "book":
      r.push(!authors && entry.edition ? `(${entry.edition} ed.). ` : "").push(entry.publisher).push(entry.publisher ? "." : "")
      break
    case "thesis":
      r.push(`[${thesisKind(entry) === "PhD thesis" ? "Doctoral dissertation" : "Master's thesis"}${entry.institution ? `, ${entry.institution}` : ""}].`)
      break
    case "report":
      r.push(entry.issue ? `(Report No. ${entry.issue}). ` : "").push(entry.institution ?? entry.publisher).push(entry.institution ?? entry.publisher ? "." : "")
      break
    default:
      r.push(entry.venue).push(entry.venue ? "." : "")
  }
  const target = link(entry)
  if (target) r.push(" ").push(target.text, { href: target.href })
  return r.end()
}

const CHICAGO_NAMES: NameListStyle = { form: "family-given", restForm: "given-family", separator: ", ", last: ", and ", two: ", and ", max: 10, keep: 7, etAl: ", et al." }

function chicago(entry: BibliographyEntry): BibliographyRun[] {
  const r = new Runs()
  const authors = authorsOf(entry) ?? editorsOf(entry)
  if (authors) r.push(nameList(authors, CHICAGO_NAMES)).push(!entry.authors?.length ? (authors.length > 1 ? ", eds." : ", ed.") : "").push(". ")
  const titled = entry.type === "book" || entry.type === "report"
  const title = () => titled ? r.push(entry.title, { italic: true }).push(". ") : r.push(`“${entry.title}.” `)
  // Without authors the title leads and the year follows it.
  if (!authors) title()
  r.push(`${yearText(entry)}. `)
  if (authors) title()
  switch (entry.type) {
    case "article":
      r.push(entry.venue, { italic: true }).push(entry.volume ? ` ${entry.volume}` : "").push(entry.issue ? ` (${entry.issue})` : "").push(entry.pages ? `: ${pageRange(entry.pages)}` : "").push(".")
      break
    case "inproceedings":
    case "chapter":
      r.push("In ").push(entry.venue ?? "Proceedings", { italic: true })
      if (entry.type === "chapter" && editorsOf(entry)) r.push(`, edited by ${nameList(entry.editors!, { ...CHICAGO_NAMES, form: "given-family" })}`)
      r.push(entry.pages ? `, ${pageRange(entry.pages)}` : "").push(". ").push(entry.publisher).push(entry.publisher ? "." : "")
      break
    case "book":
      r.push(entry.edition ? `${entry.edition} ed. ` : "").push(entry.publisher).push(entry.publisher ? "." : "")
      break
    case "thesis":
      r.push(`${thesisKind(entry) === "PhD thesis" ? "PhD diss." : "Master's thesis"}${entry.institution ? `, ${entry.institution}` : ""}.`)
      break
    default:
      r.push([entry.venue, entry.institution ?? entry.publisher].filter(Boolean).join(". ")).push(entry.venue || entry.institution || entry.publisher ? "." : "")
  }
  const target = link(entry)
  if (target) r.push(" ").push(target.text, { href: target.href }).push(".")
  return r.end()
}

function mla(entry: BibliographyEntry): BibliographyRun[] {
  const r = new Runs()
  const authors = authorsOf(entry) ?? editorsOf(entry)
  if (authors) {
    const first = formatName(authors[0], "family-given")
    r.push(authors.length === 1 ? first : authors.length === 2 ? `${first}, and ${formatName(authors[1], "given-family")}` : `${first}, et al`)
    r.push(!entry.authors?.length ? (authors.length > 1 ? ", editors" : ", editor") : "").push(". ")
  }
  if (entry.type === "book") r.push(entry.title, { italic: true }).push(". ")
  else r.push(`“${entry.title}.” `)
  const container: string[] = []
  if (entry.type !== "book" && entry.venue) {
    r.push(entry.venue, { italic: true })
    container.push("")
  }
  if (entry.type === "chapter" && editorsOf(entry)) container.push(`edited by ${entry.editors!.map((name) => formatName(name, "given-family")).join(" and ")}`)
  if (entry.edition) container.push(`${entry.edition} ed.`)
  if (entry.volume) container.push(`vol. ${entry.volume}`)
  if (entry.issue && entry.type === "article") container.push(`no. ${entry.issue}`)
  if (entry.type !== "article") container.push(...[entry.publisher ?? entry.institution].filter((part): part is string => Boolean(part)))
  if (entry.year !== undefined) container.push(String(entry.year))
  if (entry.pages) container.push(`${/[-–]/.test(entry.pages) ? "pp." : "p."} ${pageRange(entry.pages)}`)
  const head = container[0] === "" ? container.slice(1) : container
  if (head.length) r.push(container[0] === "" ? `, ${head.join(", ")}` : head.join(", "))
  if (container.length) r.push(".")
  if (entry.doi) r.push(" ").push(`https://doi.org/${entry.doi}`, { href: doiUrl(entry.doi) }).push(".")
  else if (entry.url) r.push(" ").push(entry.url.replace(/^https?:\/\//, ""), { href: entry.url }).push(".")
  if (entry.accessed) r.push(` Accessed ${entry.accessed}.`)
  return r.end()
}

const HARVARD_NAMES: NameListStyle = { form: "family-initials", separator: ", ", last: " and ", max: 4, keep: 1, etAl: " et al." }

function harvard(entry: BibliographyEntry): BibliographyRun[] {
  const r = new Runs()
  const authors = authorsOf(entry) ?? editorsOf(entry)
  if (authors) r.push(nameList(authors, HARVARD_NAMES).replace(/\. (?=\p{Lu}\.)/gu, ".")).push(!entry.authors?.length ? ` (${authors.length > 1 ? "eds" : "ed."})` : "").push(" ")
  const italicTitle = entry.type === "book" || entry.type === "thesis" || entry.type === "report" || entry.type === "web"
  if (!authors) r.push(entry.title, { italic: italicTitle }).push(` (${yearText(entry)})`)
  else {
    r.push(`(${yearText(entry)}) `)
    if (italicTitle) r.push(entry.title, { italic: true })
    else r.push(`‘${entry.title}’`)
  }
  switch (entry.type) {
    case "article":
      r.push(", ").push(entry.venue, { italic: true }).push(entry.volume ? `, ${entry.volume}` : "").push(entry.issue ? `(${entry.issue})` : "").push(entry.pages ? `, pp. ${pageRange(entry.pages)}` : "")
      break
    case "inproceedings":
    case "chapter":
      r.push(", in ").push(entry.type === "chapter" && editorsOf(entry) ? `${nameList(entry.editors!, HARVARD_NAMES)} (${entry.editors!.length > 1 ? "eds" : "ed."}) ` : "").push(entry.venue ?? "Proceedings", { italic: true }).push(entry.publisher ? `. ${entry.publisher}` : "").push(entry.pages ? `, pp. ${pageRange(entry.pages)}` : "")
      break
    case "book":
      r.push(entry.edition ? `. ${entry.edition} edn` : "").push(entry.publisher ? `. ${entry.publisher}` : "")
      break
    case "thesis":
      r.push(`. ${thesisKind(entry).replace("PhD thesis", "PhD thesis")}${entry.institution ? `. ${entry.institution}` : ""}`)
      break
    default:
      r.push([entry.venue, entry.institution ?? entry.publisher].filter(Boolean).map((part) => `. ${part}`).join(""))
  }
  r.push(".")
  const target = link(entry)
  if (target) r.push(" Available at: ").push(target.text, { href: target.href }).push(entry.accessed ? ` (Accessed: ${entry.accessed})` : "").push(".")
  return r.end()
}

const FORMATTERS: Record<CitationStyle, (entry: BibliographyEntry) => BibliographyRun[]> = {
  ieee,
  vancouver: (entry) => vancouver(entry),
  "springer-basic": (entry) => vancouver(entry, true),
  nature,
  "american-physics-society": aps,
  "association-for-computing-machinery": acm,
  apa,
  "chicago-author-date": chicago,
  mla,
  "harvard-cite-them-right": harvard,
}

function label(style: CitationStyle, number: number): string | undefined {
  switch (style) {
    case "ieee":
    case "association-for-computing-machinery":
    case "american-physics-society":
      return `[${number}]`
    case "vancouver":
    case "nature":
    case "springer-basic":
      return `${number}.`
    default:
      return undefined
  }
}

function authorSortKey(entry: BibliographyEntry): string {
  const names = entry.authors?.length ? entry.authors : entry.editors?.length ? entry.editors : undefined
  // Without names the title stands in the author position and sorts as written.
  return names ? names.map((name) => parseName(name).family.toLowerCase()).join(" ") : entry.title.toLowerCase().replace(/^(?:the|a|an)\s+/, "")
}

/** One entry in the given style. */
export function formatBibliographyRuns(entry: BibliographyEntry, style: CitationStyle): BibliographyRun[] {
  return FORMATTERS[style](entry)
}

/**
 * The reference list as printed: cited entries only, in citation order for
 * numeric styles (`citationOrder` from `computeReferenceNumbering`, which
 * already sorts ACM alphabetically) and alphabetically by author, year and
 * title for author-date styles.
 */
export function formatBibliography(entries: ReadonlyMap<string, BibliographyEntry>, style: CitationStyle, citationOrder: readonly string[]): FormattedBibliographyItem[] {
  const cited = citationOrder.filter((key) => entries.has(key))
  if (isNumericCitationStyle(style)) {
    return cited.map((key, index) => ({ key, label: label(style, index + 1), runs: formatBibliographyRuns(entries.get(key)!, style) }))
  }
  const sorted = cited.map((key) => entries.get(key)!).sort((a, b) => authorSortKey(a).localeCompare(authorSortKey(b)) || (a.year ?? 0) - (b.year ?? 0) || a.title.localeCompare(b.title))
  return sorted.map((entry) => ({ key: entry.key, runs: formatBibliographyRuns(entry, style) }))
}

/** Plain text of formatted runs, for tests and text exports. */
export function bibliographyRunsText(runs: readonly BibliographyRun[]): string {
  return runs.map((run) => run.text).join("")
}
