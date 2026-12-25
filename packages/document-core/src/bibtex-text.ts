/**
 * LaTeX text and BibTeX name handling for the BibTeX importer. Everything is
 * pure and total: unknown constructs are left visible and reported, never thrown.
 */

const COMBINING: Readonly<Record<string, string>> = {
  "`": "\u0300", "'": "\u0301", "^": "\u0302", "~": "\u0303", "=": "\u0304", ".": "\u0307", '"': "\u0308",
  u: "\u0306", v: "\u030C", c: "\u0327", H: "\u030B", k: "\u0328", r: "\u030A",
}
const SPECIAL_LETTERS: Readonly<Record<string, string>> = {
  ss: "ß", aa: "å", AA: "Å", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", o: "ø", O: "Ø", l: "ł", L: "Ł", i: "i", j: "j",
}
const TEXT_WRAPPERS = "textit|textbf|emph|textsc|texttt|textrm|textsf|textnormal|textup|textsl|mathrm|mathit|mbox|hbox|text|url|textsuperscript|textsubscript"
const ESCAPED = "\uE000"
const OPEN_BRACE = `${ESCAPED}1`
const CLOSE_BRACE = `${ESCAPED}2`

function baseLetter(value: string): string {
  return value.startsWith("\\") ? value.slice(1) : value
}

/** Replace `\"o`, `\'{e}`, `\c{c}`, `\v s`, … with composed Unicode letters. */
function applyAccents(text: string): string {
  return text
    .replace(/\\([`'^"~=.])\s*(?:\{\s*(\\[ij]|[A-Za-z])\s*\}|(\\[ij](?![A-Za-z])|[A-Za-z]))/g, (_match, accent: string, braced?: string, bare?: string) =>
      `${baseLetter(braced ?? bare ?? "")}${COMBINING[accent]}`)
    .replace(/\\([uvcHkr])(?:\s*\{\s*(\\[ij]|[A-Za-z])\s*\}|\s+([A-Za-z]))/g, (_match, accent: string, braced?: string, bare?: string) =>
      `${baseLetter(braced ?? bare ?? "")}${COMBINING[accent]}`)
    .normalize("NFC")
}

function applySpecialLetters(text: string): string {
  return text.replace(/\\(ss|aa|AA|ae|AE|oe|OE|o|O|l|L|i|j)(?![A-Za-z])(?:\{\}|\s)?/g, (_match, name: string) => SPECIAL_LETTERS[name] ?? name)
}

export interface CleanResult {
  text: string
  /** Backslash commands that were not understood and are left in the text. */
  unknownCommands: string[]
}

/** Convert a raw BibTeX value (braces intact) into plain Unicode text. */
export function cleanLatex(raw: string): CleanResult {
  let text = raw
    .replace(/\\([{}])/g, (_match, brace: string) => brace === "{" ? OPEN_BRACE : CLOSE_BRACE)
    .replace(/\\([&%$#_])/g, "$1")
  text = text.replace(/\\(BibTeX|LaTeX|TeX)(?![A-Za-z])(?:\{\})?/g, "$1")
  text = applyAccents(text)
  text = applySpecialLetters(text)
  const wrapper = new RegExp(`\\\\(?:${TEXT_WRAPPERS})\\s*\\{([^{}]*)\\}`, "g")
  for (let pass = 0; pass < 8; pass += 1) {
    const unwrapped = text.replace(wrapper, "$1")
    if (unwrapped === text) break
    text = unwrapped
  }
  text = text.replace(/\\href\s*\{[^{}]*\}\s*\{([^{}]*)\}/g, "$1")
  text = text
    .replace(/---/g, "\u2014").replace(/--/g, "\u2013")
    .replace(/``/g, "\u201C").replace(/''/g, "\u201D")
    .replace(/\\[ \\,;!]/g, " ").replace(/~/g, " ")
  // Inline math is passed through untouched, so its commands are not "unknown".
  // Braces after an unknown command are part of its argument, so keep them.
  text = text.replace(/(\\[A-Za-z]+)\{([^{}]*)\}/g, (match, command: string, argument: string) =>
    /^\\(?:TeX|LaTeX|BibTeX)$/.test(command) ? match : `${command}${OPEN_BRACE}${argument}${CLOSE_BRACE}`)
  const withoutMath = text.replace(/\$[^$]*\$/g, "")
  const unknownCommands = [...new Set(withoutMath.match(/\\[A-Za-z]+/g) ?? [])]
  text = text.replace(/[{}]/g, "").replaceAll(OPEN_BRACE, "{").replaceAll(CLOSE_BRACE, "}")
  return { text: text.replace(/\s+/g, " ").trim(), unknownCommands }
}

/** Whitespace-delimited words; whitespace inside braces does not split. */
function topLevelWords(value: string): string[] {
  const words: string[] = []
  let depth = 0
  let current = ""
  for (const char of value) {
    if (char === "{") depth += 1
    else if (char === "}") depth = Math.max(0, depth - 1)
    if (depth === 0 && /\s/.test(char)) {
      if (current) words.push(current)
      current = ""
    } else current += char
  }
  if (current) words.push(current)
  return words
}

/** Split on `separator` tokens that sit outside braces. */
function splitTopLevel(value: string, separator: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ""
  for (const char of value) {
    if (char === "{") depth += 1
    else if (char === "}") depth = Math.max(0, depth - 1)
    if (depth === 0 && char === separator) {
      parts.push(current)
      current = ""
    } else current += char
  }
  parts.push(current)
  return parts
}

/** True when the whole string is a single brace group, e.g. `{World Health Organization}`. */
function isWholeBraceGroup(value: string): boolean {
  if (!value.startsWith("{") || !value.endsWith("}")) return false
  let depth = 0
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "{") depth += 1
    else if (value[index] === "}") {
      depth -= 1
      if (depth === 0 && index < value.length - 1) return false
    }
  }
  return depth === 0
}

/** Split an author/editor list on top-level `and`. */
export function splitNames(raw: string): string[] {
  const names: string[] = []
  let current: string[] = []
  for (const word of topLevelWords(raw)) {
    if (word.toLowerCase() === "and") {
      if (current.length) names.push(current.join(" "))
      current = []
    } else current.push(word)
  }
  if (current.length) names.push(current.join(" "))
  return names
}

const startsLowercase = (word: string) => /^[a-z]/.test(word.replace(/^[{\\"'`^~=.]+/, ""))

export interface NameResult {
  name?: string
  /** "others" is a BibTeX truncation marker, not a person. */
  others?: boolean
  unknownCommands: string[]
}

/** Normalize one BibTeX name to "Family, Given". Corporate `{Names}` pass through whole. */
export function normalizeName(raw: string): NameResult {
  const trimmed = raw.trim()
  if (trimmed.toLowerCase() === "others") return { others: true, unknownCommands: [] }
  const unknown: string[] = []
  const clean = (value: string) => {
    const result = cleanLatex(value)
    unknown.push(...result.unknownCommands)
    return result.text
  }
  if (isWholeBraceGroup(trimmed)) {
    const name = clean(trimmed.slice(1, -1))
    return { ...(name ? { name } : {}), unknownCommands: unknown }
  }
  const commaParts = splitTopLevel(trimmed, ",").map((part) => part.trim())
  let family: string
  let given = ""
  if (commaParts.length > 1) {
    family = commaParts[0] ?? ""
    given = commaParts[commaParts.length - 1] ?? ""
    // "Family, Jr., Given": the suffix stays attached to the family name.
    if (commaParts.length > 2) family = `${family} ${commaParts.slice(1, -1).join(" ")}`
  } else {
    const words = topLevelWords(trimmed)
    const last = words.length - 1
    const vonStart = words.slice(0, last).findIndex(startsLowercase)
    const split = vonStart >= 0 ? vonStart : Math.max(0, last)
    given = words.slice(0, split).join(" ")
    family = words.slice(split).join(" ")
  }
  const familyText = clean(family)
  const givenText = clean(given)
  const name = givenText ? `${familyText}, ${givenText}` : familyText
  return { ...(name ? { name } : {}), unknownCommands: unknown }
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]

export function monthNumber(value: string): number | undefined {
  const text = value.trim().toLowerCase().replace(/\.$/, "")
  if (/^\d{1,2}$/.test(text)) {
    const number = Number(text)
    return number >= 1 && number <= 12 ? number : undefined
  }
  const index = MONTHS.findIndex((month) => text.length >= 3 && month.startsWith(text))
  return index >= 0 ? index + 1 : undefined
}

export const MONTH_MACROS: Readonly<Record<string, string>> = Object.fromEntries(MONTHS.map((month) => [month.slice(0, 3), month[0]!.toUpperCase() + month.slice(1)]))

export function normalizeDoi(raw: string): string {
  let value = raw.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "")
  try { value = decodeURIComponent(value) } catch { /* keep the undecoded value */ }
  return value.replace(/[\s.,;]+$/, "")
}
