import { markdownOpaqueRanges } from "./markdown-syntax"
import { normalizeTexMathDelimiters } from "./underleaf-md-chat"
import { DIV_OPENER, findDivClose, parseDivAttributes } from "./underleaf-md-div"
import {
  BRACED_KEY,
  CITE_CLOSE,
  CITE_OPEN,
  FENCE_CLOSE,
  FENCE_OPEN,
  ID_CLOSE,
  ID_OPEN,
  imageAttributes,
  MAX_ID_LENGTH,
  SENTINEL_PATTERN,
} from "./underleaf-md-shared"

export interface Preprocessed {
  /** Standard Markdown with sentinels in place of Underleaf-only syntax. */
  source: string
  /** How many fences and divs were captured. */
  fences: number
}

const ID = `[^\\s{}\\\\]{1,${MAX_ID_LENGTH}}`
const STANDALONE_ID = new RegExp(`^ {0,3}\\{#(${ID})\\}[ \\t]*$`)
const MATH_FENCE = new RegExp(`^ {0,3}\\$\\$[ \\t]*(?:\\{#(${ID})\\}[ \\t]*)?$`)
const MATH_ONE_LINE = new RegExp(`^ {0,3}\\$\\$([^$]+)\\$\\$[ \\t]*(?:\\{#(${ID})\\}[ \\t]*)?$`)
/** A line holding only `{pagebreak}` (or LaTeX's `\\newpage`) is a page break. */
const PAGE_BREAK_LINE = /^ {0,3}(?:\{pagebreak\}|\\newpage|\\pagebreak)[ \t]*$/
const SOLE_IMAGE = /^ {0,3}!\[.*\]\(.*\)$/
const FENCE_OPENER = /^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$/
const CAPTURED_LANGUAGE = /^(underleaf|bibtex|chart|plot|drawing|mermaid|terminal|entry)(?=\s|$|\{)/i
/** `\\quad {#eq-id}` or `{#eq-id}` written inside one-line display math, before the closing `$$`. */
const MATH_INNER_ID = new RegExp(`(?:\\\\(?:quad|qquad)[ \\t]*)?\\{#(${ID})\\}[ \\t]*$`)

const PLAIN_ID = new RegExp(`^[^\\s{}\\\\]{1,${MAX_ID_LENGTH}}$`)

/** `rest {#id}` at the end of a line (linear time: no backtracking over long lines). */
function trailingId(line: string): { rest: string; id: string } | null {
  const trimmed = line.trimEnd()
  if (!trimmed.endsWith("}")) return null
  const open = trimmed.lastIndexOf("{#")
  if (open < 0 || trimmed[open - 1] === "\\") return null
  const id = trimmed.slice(open + 2, -1)
  return PLAIN_ID.test(id) ? { rest: trimmed.slice(0, open).trimEnd(), id } : null
}

/**
 * Pandoc's rule for single-dollar math: `$` opens math only before a non-space
 * and closes it only after a non-space and not before a digit. Pairs that
 * break it ("$5 and $10") are prices, so their opener is escaped before the
 * Markdown parser can turn them into an equation.
 */
const LIST_ITEM_LINE = /^\s*(?:[-*+]|\d+[.)])\s/

function protectCurrency(line: string): string {
  if (!line.includes("$")) return line
  if (line.startsWith("\t") || (line.startsWith("    ") && !LIST_ITEM_LINE.test(line))) return line
  let out = ""
  let index = 0
  while (index < line.length) {
    const char = line[index]!
    if (char === "\\") { out += line.slice(index, index + 2); index += 2; continue }
    if (char === "`") {
      let run = 1
      while (line[index + run] === "`") run += 1
      const close = line.indexOf("`".repeat(run), index + run)
      const end = close < 0 ? index + run : close + run
      out += line.slice(index, end)
      index = end
      continue
    }
    if (char === "$" && line[index + 1] === "$") { out += "$$"; index += 2; continue }
    if (char === "$") {
      let close = index + 1
      while (close < line.length && line[close] !== "$") close += line[close] === "\\" ? 2 : 1
      if (close >= line.length || line[close + 1] === "$") { out += char; index += 1; continue }
      const opens = !/\s/.test(line[index + 1] ?? " ")
      const closes = !/\s/.test(line[close - 1] ?? " ") && !/\d/.test(line[close + 1] ?? "")
      if (opens && closes) { out += line.slice(index, close + 1); index = close + 1 } else { out += "\\$"; index += 1 }
      continue
    }
    out += char
    index += 1
  }
  return out
}

function idLine(id: string): string[] {
  return ["", `${ID_OPEN}${id}${ID_CLOSE}`, ""]
}

/** A closing fence, optionally followed by the block's `{#id}` (agents put it there by habit). */
const FENCE_CLOSER = /^ {0,3}(`{3,}|~{3,})[ \t]*(?:\{#([^\s{}\\]{1,256})\}[ \t]*)?$/

function scanLines(source: string): Preprocessed {
  const lines = source.split("\n")
  const out: string[] = []
  let fence: { char: string; length: number } | null = null
  let math = false
  let mathId: string | undefined
  let fences = 0
  const capture = () => { out.push("", `${FENCE_OPEN}${fences}${FENCE_CLOSE}`, ""); fences += 1 }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!
    if (fence) {
      const close = FENCE_CLOSER.exec(line)
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length) {
        fence = null
        // "``` {#lst-a}": an ID on the closing line names the block, as it does after any other block.
        if (close[2]) { out.push(close[1]!, ...idLine(close[2])); continue }
      }
      out.push(line)
      continue
    }
    if (math) {
      const close = MATH_FENCE.exec(line)
      if (close) {
        math = false
        out.push("$$")
        const id = close[1] ?? mathId
        if (id) out.push(...idLine(id))
        continue
      }
      out.push(line)
      continue
    }
    const div = DIV_OPENER.exec(line)
    if (div && parseDivAttributes(div[2]!)) {
      const close = findDivClose(lines, index + 1)
      if (close >= 0) {
        capture()
        index = close
        continue
      }
    }
    const open = FENCE_OPENER.exec(line)
    if (open && !(open[2]![0] === "`" && open[3]!.includes("`"))) {
      const marker = open[2]!
      const info = open[3]!.trim()
      if (open[1] === "" && CAPTURED_LANGUAGE.test(info)) {
        let end = index + 1
        while (end < lines.length) {
          const close = FENCE_CLOSER.exec(lines[end]!)
          if (close && close[1]![0] === marker[0] && close[1]!.length >= marker.length) break
          end += 1
        }
        capture()
        index = Math.min(end, lines.length - 1)
        continue
      }
      fence = { char: marker[0]!, length: marker.length }
      out.push(line)
      continue
    }
    const oneLine = MATH_ONE_LINE.exec(line)
    if (oneLine) {
      const inner = oneLine[2] ? null : MATH_INNER_ID.exec(oneLine[1]!)
      const body = inner ? oneLine[1]!.slice(0, inner.index) : oneLine[1]!
      out.push("$$", body.trim(), "$$")
      const id = oneLine[2] ?? inner?.[1]
      if (id) out.push(...idLine(id))
      continue
    }
    const mathOpen = MATH_FENCE.exec(line)
    if (mathOpen) {
      math = true
      mathId = mathOpen[1]
      out.push("$$")
      continue
    }
    if (PAGE_BREAK_LINE.test(line)) {
      capture()
      continue
    }
    const standalone = STANDALONE_ID.exec(line)
    if (standalone) {
      out.push(...idLine(standalone[1]!))
      continue
    }
    const image = imageAttributes(line)
    if (image) {
      out.push(image.image, ...(image.id === undefined ? [] : idLine(image.id)))
      continue
    }
    const trailing = trailingId(line)
    if (trailing) {
      const id = trailing.id
      const rest = trailing.rest
      if (!rest.trim()) out.push(...idLine(id))
      else if (SOLE_IMAGE.test(rest)) out.push(rest, ...idLine(id))
      else out.push(`${protectCurrency(rest)} ${ID_OPEN}${id}${ID_CLOSE}`)
      continue
    }
    out.push(protectCurrency(line))
  }
  return { source: out.join("\n"), fences }
}

const PLAIN_KEY_AT = /[A-Za-z0-9_](?:[A-Za-z0-9_:.-]*[A-Za-z0-9_])?/y
/** In a group a plain key may hold letters of any script, so `[@müller2020]` is read whole and reported, not cut to `m`. */
const UNICODE_KEY_AT = /[\p{L}\p{N}_](?:[\p{L}\p{N}_:.-]*[\p{L}\p{N}_])?/uy

function readKey(text: string, start: number, unicode: boolean): { key: string; end: number } | null {
  if (text[start] === "{") {
    const close = text.indexOf("}", start)
    if (close < 0 || close - start > 258) return null
    const key = text.slice(start + 1, close)
    return BRACED_KEY.test(key) ? { key, end: close + 1 } : null
  }
  const pattern = unicode ? UNICODE_KEY_AT : PLAIN_KEY_AT
  pattern.lastIndex = start
  const match = pattern.exec(text)
  // A bare `@müller` is left as text rather than read as `@m`; CJK text runs on without spaces.
  const next = match ? text.codePointAt(start + match[0].length) : undefined
  if (!match || (next !== undefined && next < 0x2e80 && /[\p{L}\p{N}]/u.test(String.fromCodePoint(next)))) return null
  return match[0].length <= 256 ? { key: match[0], end: start + match[0].length } : null
}

/** The end of a `[@a; @b, p. 4]` group starting at `start`, or null when it is not one. */
function readGroup(text: string, start: number): number | null {
  let position = start + 1
  for (;;) {
    while (text[position] === " ") position += 1
    if (text[position] === "-") position += 1
    if (text[position] !== "@") return null
    const key = readKey(text, position + 1, true)
    if (!key) return null
    position = key.end
    while (text[position] === " ") position += 1
    if (text[position] === ",") {
      let stop = position + 1
      while (stop < text.length && !"];[\n".includes(text[stop]!)) stop += 1
      if (!text.slice(position + 1, stop).trim()) return null
      position = stop
    }
    if (text[position] === ";") { position += 1; continue }
    if (text[position] === "]") { position += 1; break }
    return null
  }
  if (text.startsWith("{.prose}", position)) return position + "{.prose}".length
  return text[position] === "(" || text[position] === "[" ? null : position
}

function boundary(text: string, index: number): boolean {
  const previous = text[index - 1] ?? ""
  if (previous && /[\p{L}\p{N}_.\/:@+%#&=?\\-]/u.test(previous)) return false
  return !(previous === "(" && text[index - 2] === "]")
}

function scanCitations(text: string, next: () => number): string {
  let out = ""
  let index = 0
  const emit = (end: number) => {
    out += `${CITE_OPEN}${next()}${CITE_CLOSE}`
    index = end
  }
  while (index < text.length) {
    const char = text[index]!
    const previous = text[index - 1] ?? ""
    if (char === "[" && text[index + 1] === "@" && !/[\\!\]]/.test(previous)) {
      const group = readGroup(text, index)
      if (group !== null) { emit(group); continue }
    }
    if ((char === "@" || (char === "-" && text[index + 1] === "@")) && boundary(text, index)) {
      const number = char === "-"
      const key = readKey(text, index + (number ? 2 : 1), false)
      if (key) {
        // `@id{.page}`: the page a cross-reference target starts on.
        const page = !number && text.startsWith("{.page}", key.end)
        emit(page ? key.end + "{.page}".length : key.end)
        continue
      }
    }
    out += char
    index += 1
  }
  return out
}

/**
 * Turn Underleaf-only syntax (`{#id}`, citations, captured fences) into
 * sentinels so the standard Markdown parser sees ordinary Markdown.
 */
export function preprocessMarkdown(markdown: string): Preprocessed {
  const unified = markdown.replace(/\r\n?/g, "\n").replace(SENTINEL_PATTERN, "")
  const { source, fences } = scanLines(normalizeTexMathDelimiters(unified))
  let citations = 0
  const next = () => citations++
  let result = ""
  let cursor = 0
  for (const { start, end } of markdownOpaqueRanges(source)) {
    result += scanCitations(source.slice(cursor, start), next) + source.slice(start, end)
    cursor = end
  }
  result += scanCitations(source.slice(cursor), next)
  return { source: result, fences }
}
