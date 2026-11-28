/**
 * Text-mode escaping for the LaTeX serializer. Everything an author typed
 * goes through `escapeLatex`; only stored TeX (math) is ever emitted raw, and
 * `math.ts` vets that first. A character that is special to TeX must never
 * reach the output unescaped, so unknown characters pass through but every
 * ASCII character with a catcode other than letter/other is mapped here.
 */

const COMMAND_FOR: Readonly<Record<string, string>> = {
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  "$": "\\$",
  "&": "\\&",
  "%": "\\%",
  "#": "\\#",
  "_": "\\_",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
  "<": "\\textless{}",
  ">": "\\textgreater{}",
  "|": "\\textbar{}",
  "`": "\\textasciigrave{}",
  "\u00a0": "~",
  "\u00ad": "\\-",
  "\u2009": "\\,",
  "\u202f": "\\,",
  "\u2212": "\\textminus{}",
  "\u2022": "\\textbullet{}",
  "\u2264": "\\ensuremath{\\leq}",
  "\u2265": "\\ensuremath{\\geq}",
  "\u2260": "\\ensuremath{\\neq}",
  "\u2248": "\\ensuremath{\\approx}",
  "\u00b1": "\\ensuremath{\\pm}",
  "\u00d7": "\\ensuremath{\\times}",
  "\u00f7": "\\ensuremath{\\div}",
  "\u2192": "\\ensuremath{\\rightarrow}",
  "\u2190": "\\ensuremath{\\leftarrow}",
  "\u221e": "\\ensuremath{\\infty}",
  "\u00b5": "\\ensuremath{\\mu}",
}
/** Characters TeX cannot take as text and that carry no content. */
const DROPPED = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200d\u2060\ufeff]/g
const OPENING_CONTEXT = /^$|[\s([{\u2014\u2013\u201c\u2018]$/

export interface EscapeOptions {
  /** Last character already written before this text, for smart quotes. */
  previous?: string
  /** Newlines become spaces (table cells, captions, headings). */
  singleLine?: boolean
}

/** Escape plain text for LaTeX text mode. */
export function escapeLatex(text: string, options: EscapeOptions = {}): string {
  const source = text.replace(/\r\n?/g, "\n").replace(/\u2028|\u2029/g, "\n").replace(DROPPED, "")
  let result = ""
  let previous = options.previous ?? ""
  for (const char of source) {
    let piece: string
    if (char === "\n") piece = options.singleLine ? " " : "\\newline{}"
    else if (char === "\t") piece = " "
    else if (char === '"') piece = OPENING_CONTEXT.test(previous) ? "``" : "''"
    // Two apostrophes in a row would typeset as one closing quote; the author typed them literally.
    else if (char === "'") piece = result.endsWith("'") ? "{}'" : "'"
    else piece = COMMAND_FOR[char] ?? char
    result += piece
    previous = char
  }
  // `--` and `---` would become dashes; the author typed hyphens.
  return result.replace(/-{2,}/g, (run) => `${"-{}".repeat(run.length - 1)}-`)
}

/** `\item [x]` and `\\ *` read the text as an optional argument or a star; an empty group stops that. */
export function guardStart(text: string): string {
  return /^[[*]/.test(text) ? `{}${text}` : text
}

/** A `%` comment line that cannot be closed early: no newline, no control characters. */
export function commentText(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, 300)
}

/** Plain text safe inside `\hypersetup{pdftitle={...}}` and similar PDF-string arguments. */
export function pdfString(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[\\{}%#$&_^~]/g, "").replace(/\s+/g, " ").trim()
}

const SAFE_SCHEMES = /^(?:https?:|mailto:)/i

/** The URL as `\href` takes it, or undefined when the scheme is not http(s) or mailto. */
export function safeHref(raw: string): string | undefined {
  const url = raw.trim().replace(/[\u0000-\u001f\u007f\s]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`)
  if (!SAFE_SCHEMES.test(url)) return undefined
  return url
    .replace(/[\\{}^|"<>`]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`)
    .replace(/[^\u0000-\u007f]/gu, (char) => encodeURIComponent(char))
    .replace(/%(?![0-9A-Fa-f]{2})/g, "\\%")
    .replace(/%([0-9A-Fa-f]{2})/g, "\\%$1")
    .replace(/[#&_]/g, (char) => `\\${char}`)
}

/** A label or citation key TeX and BibTeX both read back as written. */
export function safeKey(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9:._+/-]/g, "-")
  return cleaned || "x"
}
