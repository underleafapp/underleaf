import { BIBLIOGRAPHY_ENTRY_SCHEMA, CITATION_KEY_RULE, CITATION_KEY_SCHEMA, type BibliographyEntry } from "./references"
import { MONTH_MACROS, cleanLatex, monthNumber, normalizeDoi, normalizeName, splitNames } from "./bibtex-text"

/**
 * Deterministic, dependency-free BibTeX → Underleaf bibliography entries.
 * Never throws: every problem comes back as a diagnostic, and nothing is
 * dropped without one.
 */

export type BibtexDiagnosticCode =
  | "bibtex-syntax"
  | "bibtex-invalid-entry"
  | "bibtex-invalid-field"
  | "bibtex-unmapped-field"
  | "bibtex-duplicate-key"
  | "bibtex-latex-command"

export interface BibtexDiagnostic {
  code: BibtexDiagnosticCode
  key?: string
  severity: "warning" | "error" | "info"
  message: string
}

export interface BibtexParseResult {
  entries: BibliographyEntry[]
  diagnostics: BibtexDiagnostic[]
}

const ENTRY_TYPES: Readonly<Record<string, BibliographyEntry["type"]>> = {
  article: "article",
  inproceedings: "inproceedings", conference: "inproceedings",
  book: "book",
  incollection: "chapter", inbook: "chapter",
  phdthesis: "thesis", mastersthesis: "thesis",
  techreport: "report",
  misc: "misc", unpublished: "misc",
  online: "web", electronic: "web", www: "web",
}
const IGNORED_BLOCKS = new Set(["comment", "preamble"])

class BibtexSyntaxError extends Error {}

type Fields = Map<string, string>

class Scanner {
  position = 0
  constructor(readonly source: string) {}

  get done() { return this.position >= this.source.length }
  peek() { return this.source[this.position] }

  skipSpace() {
    while (!this.done && /\s/.test(this.source[this.position]!)) this.position += 1
  }

  /** Read a balanced `{...}` group starting at `{`; returns the inside with inner braces intact. */
  braced(): string {
    const start = this.position + 1
    let depth = 0
    for (let index = this.position; index < this.source.length; index += 1) {
      const char = this.source[index]
      if (char === "{") depth += 1
      else if (char === "}") {
        depth -= 1
        if (depth === 0) {
          this.position = index + 1
          return this.source.slice(start, index)
        }
      }
    }
    throw new BibtexSyntaxError("Unbalanced braces: a value is never closed")
  }

  quoted(): string {
    const start = this.position + 1
    let depth = 0
    for (let index = start; index < this.source.length; index += 1) {
      const char = this.source[index]
      if (char === "{") depth += 1
      else if (char === "}") depth = Math.max(0, depth - 1)
      else if (char === '"' && depth === 0) {
        this.position = index + 1
        return this.source.slice(start, index)
      }
    }
    throw new BibtexSyntaxError("Unterminated quoted value")
  }

  /** Read until one of `stops` at brace depth zero (stop character not consumed). */
  until(stops: string): string {
    const start = this.position
    let depth = 0
    while (!this.done) {
      const char = this.source[this.position]!
      if (char === "{") depth += 1
      else if (char === "}") {
        if (depth === 0 && stops.includes("}")) break
        depth = Math.max(0, depth - 1)
      } else if (depth === 0 && stops.includes(char)) break
      this.position += 1
    }
    return this.source.slice(start, this.position)
  }
}

interface ParseContext {
  macros: Map<string, string>
  diagnostics: BibtexDiagnostic[]
  key?: string
}

/** Longer values are cut: @string macros can otherwise double a value per definition until memory runs out. */
const MAX_VALUE_LENGTH = 100_000

function readValue(scanner: Scanner, context: ParseContext): string {
  let value = ""
  for (;;) {
    if (value.length > MAX_VALUE_LENGTH) {
      value = value.slice(0, MAX_VALUE_LENGTH)
      if (!context.diagnostics.some((diagnostic) => diagnostic.code === "bibtex-syntax" && diagnostic.message.startsWith("A value longer"))) {
        context.diagnostics.push({ code: "bibtex-syntax", severity: "warning", ...(context.key ? { key: context.key } : {}), message: `A value longer than ${MAX_VALUE_LENGTH} characters was cut short.` })
      }
    }
    scanner.skipSpace()
    const char = scanner.peek()
    if (char === "{") value += scanner.braced()
    else if (char === '"') value += scanner.quoted()
    else {
      const word = /^[^\s,#{}()"=]+/.exec(scanner.source.slice(scanner.position, scanner.position + 256))?.[0]
      if (!word) throw new BibtexSyntaxError("A field has no value")
      scanner.position += word.length
      if (/^\d+$/.test(word)) value += word
      else {
        const macro = context.macros.get(word.toLowerCase()) ?? MONTH_MACROS[word.toLowerCase()]
        if (macro === undefined) {
          context.diagnostics.push({ code: "bibtex-syntax", severity: "warning", ...(context.key ? { key: context.key } : {}), message: `Undefined @string macro "${word}" was used as literal text.` })
          value += word
        } else value += macro
      }
    }
    scanner.skipSpace()
    if (scanner.peek() === "#") scanner.position += 1
    else return value
  }
}

/** Parse `name = value, …` up to the closing delimiter; duplicate names keep the first. */
function readFields(scanner: Scanner, context: ParseContext, close: string): Fields {
  const fields: Fields = new Map()
  for (;;) {
    scanner.skipSpace()
    if (scanner.done) throw new BibtexSyntaxError("Entry is never closed")
    const char = scanner.peek()
    if (char === close) { scanner.position += 1; return fields }
    if (char === ",") { scanner.position += 1; continue }
    const name = scanner.until("=,})").trim().toLowerCase()
    if (scanner.peek() !== "=") {
      context.diagnostics.push({ code: "bibtex-syntax", severity: "warning", ...(context.key ? { key: context.key } : {}), message: `Skipped malformed field "${name.slice(0, 40)}" with no "=".` })
      continue
    }
    scanner.position += 1
    const value = readValue(scanner, context)
    if (fields.has(name)) {
      context.diagnostics.push({ code: "bibtex-syntax", severity: "warning", ...(context.key ? { key: context.key } : {}), message: `Field "${name}" appears twice; the first value is used.` })
    } else fields.set(name, value)
  }
}

interface CleanedField { text: string }

function field(fields: Fields, consumed: Set<string>, diagnostics: BibtexDiagnostic[], key: string, ...names: string[]): CleanedField | undefined {
  for (const name of names) {
    const raw = fields.get(name)
    if (raw === undefined) continue
    consumed.add(name)
    const cleaned = cleanLatex(raw)
    if (cleaned.unknownCommands.length) {
      diagnostics.push({ code: "bibtex-latex-command", severity: "warning", key, message: `Field "${name}" contains LaTeX the importer does not convert (${cleaned.unknownCommands.slice(0, 5).join(" ")}); it is kept as written.` })
    }
    if (cleaned.text) return { text: cleaned.text }
  }
  return undefined
}

function nameList(fields: Fields, consumed: Set<string>, diagnostics: BibtexDiagnostic[], key: string, name: "author" | "editor"): string[] | undefined {
  const raw = fields.get(name)
  if (raw === undefined) return undefined
  consumed.add(name)
  const names: string[] = []
  for (const part of splitNames(raw)) {
    const result = normalizeName(part)
    if (result.unknownCommands.length) {
      diagnostics.push({ code: "bibtex-latex-command", severity: "warning", key, message: `A ${name} name contains LaTeX the importer does not convert (${result.unknownCommands.slice(0, 5).join(" ")}).` })
    }
    // "and others" is standard BibTeX for "et al."; only the named people are kept, which needs no action.
    if (result.others) diagnostics.push({ code: "bibtex-invalid-field", severity: "info", key, message: `"and others" (et al.) in ${name}: the named ${name}s are kept; no action needed unless you know the rest.` })
    else if (result.name) names.push(result.name)
  }
  return names.length ? names : undefined
}

function urlFrom(value: string | undefined): string | undefined {
  return value ? /https?:\/\/[^\s{}<>"]+/i.exec(value)?.[0] : undefined
}

function accessedDate(value: string): string | undefined {
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value.trim())
  return match ? `${match[1]}-${match[2]!.padStart(2, "0")}-${match[3]!.padStart(2, "0")}` : undefined
}

function convertEntry(type: string, key: string, fields: Fields, diagnostics: BibtexDiagnostic[]): BibliographyEntry | undefined {
  const keyCheck = CITATION_KEY_SCHEMA.safeParse(key)
  if (!keyCheck.success) {
    diagnostics.push({ code: "bibtex-invalid-entry", severity: "error", key, message: `Citation key "${key.slice(0, 80)}" is invalid: ${CITATION_KEY_RULE}. The entry was skipped.` })
    return undefined
  }
  const mapped = ENTRY_TYPES[type]
  if (!mapped) diagnostics.push({ code: "bibtex-unmapped-field", severity: "warning", key, message: `Entry type @${type} has no direct equivalent and was imported as misc.` })
  const consumed = new Set<string>()
  const get = (...names: string[]) => field(fields, consumed, diagnostics, key, ...names)
  const candidate: Record<string, unknown> = { key, type: mapped ?? "misc" }

  candidate.title = get("title")?.text
  candidate.authors = nameList(fields, consumed, diagnostics, key, "author")
  candidate.editors = nameList(fields, consumed, diagnostics, key, "editor")

  const year = get("year", "date")?.text
  const yearMatch = year === undefined ? undefined : /\b(\d{4})\b/.exec(year)
  if (year !== undefined && !yearMatch) diagnostics.push({ code: "bibtex-invalid-field", severity: "warning", key, message: `Year "${year.slice(0, 40)}" is not a four-digit year and was dropped.` })
  if (yearMatch) candidate.year = Number(yearMatch[1])
  const month = get("month")?.text
  if (month !== undefined) {
    const number = monthNumber(month)
    if (number === undefined) diagnostics.push({ code: "bibtex-invalid-field", severity: "warning", key, message: `Month "${month.slice(0, 40)}" is not a month name or number and was dropped.` })
    else candidate.month = number
  }

  const howPublished = fields.get("howpublished")
  const howPublishedUrl = urlFrom(howPublished)
  candidate.venue = get("journal", "journaltitle", "booktitle")?.text
  if (candidate.venue === undefined && howPublished !== undefined && !howPublishedUrl) candidate.venue = get("howpublished")?.text
  if (howPublished !== undefined) consumed.add("howpublished")
  candidate.volume = get("volume")?.text
  candidate.issue = get("number", "issue")?.text
  const pages = get("pages")?.text.replace(/\s*[-‐-―]+\s*/g, "-")
  candidate.pages = pages
  candidate.publisher = get("publisher")?.text
  candidate.institution = get("institution", "school", "organization")?.text
  candidate.edition = get("edition")?.text
  candidate.note = get("note")?.text

  const doiRaw = get("doi")?.text
  if (doiRaw !== undefined) candidate.doi = normalizeDoi(doiRaw)
  const urlRaw = get("url")?.text
  const url = urlFrom(urlRaw) ?? howPublishedUrl
  if (urlRaw !== undefined && !urlFrom(urlRaw)) diagnostics.push({ code: "bibtex-invalid-field", severity: "warning", key, message: `URL "${urlRaw.slice(0, 80)}" is not an http(s) URL and was dropped.` })
  const eprint = fields.get("eprint")?.trim()
  const archive = (fields.get("archiveprefix") ?? fields.get("eprinttype") ?? "").toLowerCase()
  if (url) candidate.url = url
  else if (eprint && archive.includes("arxiv")) {
    consumed.add("eprint"); consumed.add("archiveprefix"); consumed.add("eprinttype")
    candidate.url = `https://arxiv.org/abs/${eprint}`
  }
  const accessedRaw = get("urldate", "accessed")?.text
  if (accessedRaw !== undefined) {
    const accessed = accessedDate(accessedRaw)
    if (accessed) candidate.accessed = accessed
    else diagnostics.push({ code: "bibtex-invalid-field", severity: "warning", key, message: `Access date "${accessedRaw.slice(0, 40)}" is not YYYY-MM-DD and was dropped.` })
  }

  const unmapped = [...fields.keys()].filter((name) => !consumed.has(name) && fields.get(name)!.trim() !== "")
  if (unmapped.length) diagnostics.push({ code: "bibtex-unmapped-field", severity: "warning", key, message: `Unmapped field${unmapped.length === 1 ? "" : "s"} not imported: ${unmapped.join(", ")}.` })

  // Drop only the offending optional fields, so one bad value never loses the entry.
  const required = new Set(["key", "type", "title"])
  for (let attempt = 0; attempt < 8; attempt += 1) {
    for (const name of Object.keys(candidate)) if (candidate[name] === undefined) delete candidate[name]
    const result = BIBLIOGRAPHY_ENTRY_SCHEMA.safeParse(candidate)
    if (result.success) return result.data
    const fatal = result.error.issues.find((issue) => required.has(String(issue.path[0])) || issue.path.length === 0)
    if (fatal) {
      const missing = fatal.path[0] === "title" && candidate.title === undefined
      diagnostics.push({ code: "bibtex-invalid-entry", severity: "error", key, message: `${missing ? "Entry has no title" : `Entry is invalid (${fatal.path.join(".") || "entry"}: ${fatal.message})`}; it was skipped.` })
      return undefined
    }
    for (const issue of result.error.issues) {
      const name = String(issue.path[0])
      if (candidate[name] !== undefined) {
        delete candidate[name]
        diagnostics.push({ code: "bibtex-invalid-field", severity: "warning", key, message: `Field "${name}" was dropped: ${issue.message}.` })
      }
    }
  }
  diagnostics.push({ code: "bibtex-invalid-entry", severity: "error", key, message: "Entry could not be made valid; it was skipped." })
  return undefined
}

export function parseBibtex(source: string): BibtexParseResult {
  const entries: BibliographyEntry[] = []
  const diagnostics: BibtexDiagnostic[] = []
  try {
    const scanner = new Scanner(source.replace(/^﻿/, ""))
    const macros = new Map<string, string>()
    const seen = new Set<string>()
    for (;;) {
      const at = scanner.source.indexOf("@", scanner.position)
      if (at < 0) break
      scanner.position = at + 1
      const type = /^[A-Za-z]+/.exec(scanner.source.slice(scanner.position, scanner.position + 40))?.[0]
      if (!type) continue
      scanner.position += type.length
      scanner.skipSpace()
      const open = scanner.peek()
      if (open !== "{" && open !== "(") continue
      const close = open === "{" ? "}" : ")"
      const lower = type.toLowerCase()
      const context: ParseContext = { macros, diagnostics }
      try {
        if (IGNORED_BLOCKS.has(lower)) {
          if (open === "{") scanner.braced()
          else scanner.position = Math.max(scanner.position, scanner.source.indexOf(")", scanner.position) + 1)
          continue
        }
        scanner.position += 1
        if (lower === "string") {
          for (const [name, value] of readFields(scanner, context, close)) macros.set(name, value)
          continue
        }
        scanner.skipSpace()
        const key = scanner.until(`,${close}`).trim()
        context.key = key
        if (scanner.peek() === ",") scanner.position += 1
        const fields = readFields(scanner, context, close)
        if (seen.has(key)) {
          diagnostics.push({ code: "bibtex-duplicate-key", severity: "warning", key, message: `Duplicate citation key "${key}" in the BibTeX source; the later entry was skipped.` })
          continue
        }
        const entry = convertEntry(lower, key, fields, diagnostics)
        if (entry) {
          seen.add(key)
          entries.push(entry)
        }
      } catch (error) {
        if (!(error instanceof BibtexSyntaxError)) throw error
        diagnostics.push({ code: "bibtex-syntax", severity: "error", ...(context.key ? { key: context.key } : {}), message: `${error.message}; parsing stopped at this entry.` })
        break
      }
    }
  } catch (error) {
    diagnostics.push({ code: "bibtex-syntax", severity: "error", message: `The BibTeX could not be read: ${error instanceof Error ? error.message : "unknown error"}.` })
  }
  return { entries, diagnostics }
}

export interface MergeResult {
  entries: BibliographyEntry[]
  added: string[]
  replaced: string[]
  /** Keys whose imported entry was ignored because the key already exists. */
  skipped: string[]
}

/** Merge imported entries into an existing list by key; existing entries keep their position. */
export function mergeBibliographyEntries(existing: readonly BibliographyEntry[], incoming: readonly BibliographyEntry[], onConflict: "skip" | "replace" = "skip"): MergeResult {
  const byKey = new Map(incoming.map((entry) => [entry.key, entry]))
  const present = new Set(existing.map((entry) => entry.key))
  const added: string[] = []
  const replaced: string[] = []
  const skipped: string[] = []
  for (const entry of incoming) {
    if (!present.has(entry.key)) added.push(entry.key)
    else if (onConflict === "replace") replaced.push(entry.key)
    else skipped.push(entry.key)
  }
  const kept = existing.map((entry) => (onConflict === "replace" ? byKey.get(entry.key) : undefined) ?? entry)
  return { entries: [...kept, ...incoming.filter((entry) => added.includes(entry.key))], added, replaced, skipped }
}
