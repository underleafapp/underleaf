import { FRONT_MATTER_SCHEMA, type FrontMatter } from "@underleaf/document-core/front-matter"

/**
 * Pandoc-style YAML front matter at the very top of a Markdown write sets the title block:
 *
 *   ---
 *   title: Routed Sparse Attention
 *   author:
 *     - name: Maya Chen
 *       affiliation: Northfield University
 *   abstract: |
 *     One paragraph.
 *   keywords: [attention, sparsity]
 *   ---
 *
 * Agents already write this for pandoc and Quarto, so they need no separate settings call. Only a
 * small YAML subset is read (scalars, quoted strings, | and > blocks, lists, lists of maps); the
 * result is validated against the front-matter schema like any other write.
 */

type Yaml = string | Yaml[] | { [key: string]: Yaml }
interface Line { indent: number; text: string }

const OPEN = /^---[ \t]*\r?\n/
const KEY = /^([A-Za-z][\w-]*)\s*:(?:\s+(.*))?$/

function scalar(raw: string): Yaml {
  const text = raw.trim()
  if (/^\[.*\]$/.test(text)) return splitInline(text.slice(1, -1)).map(scalar)
  if (text.length >= 2 && ((text[0] === '"' && text.endsWith('"')) || (text[0] === "'" && text.endsWith("'")))) {
    if (text[0] === '"') { try { return JSON.parse(text) as string } catch { return text.slice(1, -1) } }
    return text.slice(1, -1).replace(/''/g, "'")
  }
  return text.replace(/\s+#.*$/, "")
}

function splitInline(text: string): string[] {
  const items: string[] = []
  let current = "", quote = ""
  for (const char of text) {
    if (quote) { current += char; if (char === quote) quote = ""; continue }
    if (char === '"' || char === "'") { quote = char; current += char; continue }
    if (char === ",") { items.push(current); current = ""; continue }
    current += char
  }
  if (current.trim()) items.push(current)
  return items.map((item) => item.trim()).filter(Boolean)
}

/** Parse the block of lines at `indent` starting at `start`; returns the value and the next line. */
function block(lines: Line[], start: number, indent: number): [Yaml, number] {
  const first = lines[start]
  if (!first) return ["", start]
  if (first.text.startsWith("- ") || first.text === "-") {
    const items: Yaml[] = []
    let index = start
    while (index < lines.length && lines[index]!.indent === indent && (lines[index]!.text.startsWith("- ") || lines[index]!.text === "-")) {
      const rest = lines[index]!.text.slice(1).trimStart()
      const itemIndent = indent + (lines[index]!.text.length - rest.length)
      if (KEY.test(rest)) {
        // "- name: X" starts a map whose other keys are indented to the same column as "name".
        const nested: Line[] = [{ indent: itemIndent, text: rest }]
        let next = index + 1
        while (next < lines.length && lines[next]!.indent >= itemIndent) nested.push(lines[next++]!)
        items.push(block(nested, 0, itemIndent)[0])
        index = next
      } else {
        items.push(scalar(rest))
        index += 1
      }
    }
    return [items, index]
  }
  const map: { [key: string]: Yaml } = {}
  let index = start
  while (index < lines.length && lines[index]!.indent === indent) {
    const match = KEY.exec(lines[index]!.text)
    if (!match) throw new Error(`cannot read "${lines[index]!.text.slice(0, 60)}"`)
    const key = match[1]!.toLowerCase(), value = match[2]?.trim() ?? ""
    index += 1
    if (value === "|" || value === ">" || value === "|-" || value === ">-") {
      const body: Line[] = []
      while (index < lines.length && (lines[index]!.indent > indent || lines[index]!.text === "")) body.push(lines[index++]!)
      const base = Math.min(...body.filter((line) => line.text).map((line) => line.indent))
      const rows = body.map((line) => (line.text ? " ".repeat(line.indent - base) + line.text : ""))
      map[key] = value[0] === "|" ? rows.join("\n").trim() : rows.join("\n").trim().replace(/([^\n])\n(?!\n)/g, "$1 ")
    } else if (value === "") {
      if (index < lines.length && lines[index]!.indent > indent) { const [nested, next] = block(lines, index, lines[index]!.indent); map[key] = nested; index = next }
      else if (index < lines.length && lines[index]!.indent === indent && lines[index]!.text.startsWith("-")) { const [nested, next] = block(lines, index, indent); map[key] = nested; index = next }
      else map[key] = ""
    } else map[key] = scalar(value)
  }
  return [map, index]
}

const text = (value: Yaml | undefined): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined)
const list = (value: Yaml | undefined): Yaml[] => (Array.isArray(value) ? value : value === undefined || value === "" ? [] : typeof value === "string" ? splitInline(value) : [value])

function toFrontMatter(yaml: { [key: string]: Yaml }): FrontMatter {
  const affiliations: string[] = list(yaml.affiliations ?? yaml.affiliation).map((item) => (typeof item === "string" ? item : text((item as Record<string, Yaml>).name) ?? "")).filter(Boolean)
  // An author's `affiliation: 2` is the second of the listed affiliations, as in pandoc.
  const listed = affiliations.length
  const affiliationIndex = (name: string) => { if (/^\d+$/.test(name) && Number(name) >= 1 && Number(name) <= listed) return Number(name) - 1; const at = affiliations.indexOf(name); if (at >= 0) return at; affiliations.push(name); return affiliations.length - 1 }
  const authors = list(yaml.authors ?? yaml.author).map((item) => {
    if (typeof item === "string") return { name: item.trim() }
    if (Array.isArray(item)) return { name: "" }
    const marks = list(item.affiliations ?? item.affiliation).map((entry) => (typeof entry === "string" ? entry.trim() : text((entry as Record<string, Yaml>).name) ?? "")).filter(Boolean)
    const corresponding = text(item.corresponding)
    return {
      name: text(item.name) ?? "",
      ...(marks.length ? { affiliations: marks.map(affiliationIndex) } : {}),
      ...(text(item.email) ? { email: text(item.email)! } : {}),
      ...(text(item.orcid) ? { orcid: text(item.orcid)! } : {}),
      ...(corresponding === "true" || corresponding === "yes" ? { corresponding: true } : {}),
    }
  })
  const keywords = list(yaml.keywords).map((item) => (typeof item === "string" ? item.trim() : "")).filter(Boolean)
  return {
    ...(text(yaml.title) ? { title: text(yaml.title)! } : {}),
    ...(text(yaml.subtitle) ? { subtitle: text(yaml.subtitle)! } : {}),
    ...(authors.length ? { authors } : {}),
    ...(affiliations.length ? { affiliations } : {}),
    ...(text(yaml.abstract) ? { abstract: text(yaml.abstract)! } : {}),
    ...(keywords.length ? { keywords } : {}),
    ...(text(yaml.date) ? { date: text(yaml.date)! } : {}),
  }
}

const KNOWN = new Set(["title", "subtitle", "author", "authors", "affiliation", "affiliations", "abstract", "keywords", "date", "number-sections", "numbersections", "cover", "max-pages", "maxpages", "pages"])

/** Cover-page fields a `cover:` map may set; empty title, author, subject and date fall back to the title block. */
export interface CoverFromYaml {
  enabled: boolean
  title?: string; author?: string; subject?: string; date?: string; college?: string; registrationNumber?: string
  variant?: string
  lines?: { label: string; value: string }[]
}
const COVER_ALIASES: Readonly<Record<string, keyof CoverFromYaml>> = {
  title: "title", author: "author", subject: "subject", subtitle: "subject", date: "date",
  college: "college", organization: "college", organisation: "college", institution: "college", institute: "college", company: "college",
  "registration-number": "registrationNumber", registrationnumber: "registrationNumber", variant: "variant",
}

/**
 * `cover: true` adds a cover page built from the title block; `cover:` with a map sets its fields
 * (`organization`, `subject`, `variant`, `lines` of `Label: value`, …). Returns an error for anything else.
 */
function toCover(value: Yaml): CoverFromYaml | string {
  if (typeof value === "string") {
    const flag = value.trim().toLowerCase()
    if (TRUE.has(flag)) return { enabled: true }
    if (["false", "no", "off"].includes(flag)) return { enabled: false }
    return `cover takes true, false or a map of cover fields, not "${value.slice(0, 40)}"`
  }
  if (Array.isArray(value)) return "cover takes true, false or a map of cover fields, not a list"
  const cover: CoverFromYaml = { enabled: true }
  const unknown: string[] = []
  for (const [key, item] of Object.entries(value)) {
    if (key === "enabled") { cover.enabled = typeof item === "string" ? !["false", "no", "off"].includes(item.toLowerCase()) : true; continue }
    if (key === "lines") {
      cover.lines = list(item).map((line) => {
        if (typeof line === "string") { const at = line.indexOf(":"); return at > 0 ? { label: line.slice(0, at).trim(), value: line.slice(at + 1).trim() } : { label: "", value: line.trim() } }
        if (Array.isArray(line)) return { label: "", value: "" }
        return { label: text(line.label) ?? "", value: text(line.value) ?? "" }
      }).filter((line) => line.label || line.value)
      continue
    }
    const field = COVER_ALIASES[key]
    const scalarValue = text(item)
    if (!field) { unknown.push(key); continue }
    if (field === "variant" && scalarValue && !["centered", "minimal", "academic"].includes(scalarValue)) return `cover variant is centered, minimal or academic, not "${scalarValue.slice(0, 40)}"`
    if (scalarValue) (cover as unknown as Record<string, unknown>)[field] = scalarValue
  }
  if (unknown.length) return `cover has unknown field${unknown.length === 1 ? "" : "s"} ${unknown.join(", ")} (it takes title, author, subject, date, organization, registration-number, variant: centered|minimal|academic, and lines)`
  return cover
}
const TRUE = new Set(["true", "yes", "on"])

export type FrontMatterSplit =
  | { kind: "none" }
  | { kind: "ok"; frontMatter: FrontMatter; rest: string; ignored: string[]; numberSections?: boolean; cover?: CoverFromYaml; maxPages?: number | null }
  | { kind: "invalid"; message: string; rest: string }

/** A value that opens a quote, list or map it never closes on its line, named by its line. */
function unclosedValue(yamlText: string): string | null {
  const lines = yamlText.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^\s*(?:-\s+)?(?:[A-Za-z][\w-]*\s*:\s*)?(.*)$/.exec(lines[index]!)
    const value = (match?.[1] ?? "").replace(/\s+#.*$/, "").trim()
    if (!value) continue
    const closer = ({ '"': '"', "'": "'", "[": "]", "{": "}" } as Record<string, string>)[value[0]!]
    if (closer && (value.length < 2 || !value.endsWith(closer))) return `line ${index + 2}: ${value.slice(0, 40)} opens ${value[0]} without closing it`
  }
  return null
}

/** Split leading `---` YAML front matter off a Markdown write. */
export function splitFrontMatter(markdown: string): FrontMatterSplit {
  const source = markdown.replace(/^﻿/, "")
  const open = OPEN.exec(source)
  if (!open) return { kind: "none" }
  const close = /^(?:---|\.\.\.)[ \t]*$/m
  const body = source.slice(open[0].length)
  const end = close.exec(body)
  if (!end) {
    // An opening --- whose first line is a known key, never closed: the rest of the document would be read as YAML.
    const first = /^([A-Za-z][\w-]*)\s*:/.exec(body)
    if (first && KNOWN.has(first[1]!.toLowerCase())) return { kind: "invalid", message: "The front matter opened with --- on the first line is never closed: add a line of --- after its last field. It was not applied.", rest: body }
    return { kind: "none" }
  }
  const yamlText = body.slice(0, end.index)
  // A thematic break followed by prose is not front matter: it needs a known key on a line of its own
  // (not always the first: a broken first line is then reported rather than printed).
  const knownKey = yamlText.split("\n").some((line) => { const key = /^([A-Za-z][\w-]*)\s*:/.exec(line); return !!key && KNOWN.has(key[1]!.toLowerCase()) })
  if (!knownKey) return { kind: "none" }
  const rest = body.slice(end.index + end[0].length).replace(/^\r?\n/, "")
  const lines: Line[] = yamlText.split(/\r?\n/).filter((line) => !/^\s*#/.test(line)).map((line) => ({ indent: line.length - line.trimStart().length, text: line.trim() }))
  while (lines.length && lines[lines.length - 1]!.text === "") lines.pop()
  while (lines.length && lines[0]!.text === "") lines.shift()
  const unclosed = unclosedValue(yamlText)
  if (unclosed) return { kind: "invalid", message: `The front matter could not be read (${unclosed}); it was not applied.`, rest }
  try {
    const [yaml] = block(lines.filter((line, index) => line.text !== "" || index > 0), 0, lines[0]?.indent ?? 0)
    if (typeof yaml !== "object" || Array.isArray(yaml)) return { kind: "invalid", message: "The front matter must be key: value lines.", rest }
    const parsed = FRONT_MATTER_SCHEMA.safeParse(toFrontMatter(yaml))
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return { kind: "invalid", message: `The front matter is invalid (${issue?.path.join(".") || "frontMatter"}: ${issue?.message ?? "invalid"}); it was not applied.`, rest }
    }
    // pandoc's numbersections and Quarto's number-sections turn heading numbers on or off.
    const numbering = yaml["number-sections"] ?? yaml.numbersections
    const cover = yaml.cover === undefined ? undefined : toCover(yaml.cover)
    if (typeof cover === "string") return { kind: "invalid", message: `The front matter is invalid (${cover}); it was not applied.`, rest }
    // `max-pages: 1` keeps the document to that many pages: writes tighten the layout to fit.
    const pagesValue = yaml["max-pages"] ?? yaml.maxpages ?? yaml.pages
    const maxPages = typeof pagesValue === "string" && /^\d{1,3}$/.test(pagesValue.trim()) && Number(pagesValue) >= 1 ? Number(pagesValue)
      : typeof pagesValue === "string" && ["", "none", "null", "false", "~"].includes(pagesValue.trim().toLowerCase()) ? null : undefined
    if (pagesValue !== undefined && maxPages === undefined) return { kind: "invalid", message: `The front matter is invalid (max-pages takes a whole number of pages, such as 1, not "${String(pagesValue).slice(0, 20)}"); it was not applied.`, rest }
    return {
      ...(cover ? { cover } : {}),
      ...(maxPages !== undefined ? { maxPages } : {}),
      kind: "ok", frontMatter: parsed.data, rest, ignored: Object.keys(yaml).filter((key) => !KNOWN.has(key)),
      ...(typeof numbering === "string" && numbering ? { numberSections: TRUE.has(numbering.toLowerCase()) } : {}),
    }
  } catch (error) {
    return { kind: "invalid", message: `The front matter could not be read (${error instanceof Error ? error.message : "parse error"}); it was not applied.`, rest }
  }
}
