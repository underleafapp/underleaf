import { maskMarkdownCode } from "./markdown-syntax"

/**
 * Normalizations for Markdown written by chat tools and Claude Docs rather
 * than by an Underleaf agent.
 *
 * - HTML comments are dropped (the Markdown parser would otherwise show
 *   them as a stray paragraph of text). Opt-in (`chatExport` parse option).
 * - `\( ... \)` becomes inline math `$...$` and `\[ ... \]` becomes display
 *   math `$$ ... $$`, the delimiters chat tools and agents emit for LaTeX.
 *   Always on.
 *
 * Code spans, code fences and math that is already delimited are left alone.
 */

const HTML_COMMENT = /<!--[\s\S]*?-->/g
const DISPLAY_MATH = /\\\[([\s\S]{1,5000}?)\\\]/g
const INLINE_MATH = /\\\(([^\n]{1,2000}?)\\\)/g

type Replacer = (match: RegExpExecArray, source: string) => string | null

/** Apply `replace` to every match that lies entirely in prose (not code or math). */
/** `$$ {#id}`: a display-math close that CommonMark does not count as one. */
const MATH_CLOSE_ID = /^(\s{0,3}\$\$)(\s*\{#[^}\n]*\}[ \t]*)$/gm

function replaceInProse(source: string, pattern: RegExp, replace: Replacer): string {
  // Blank the id while finding math, or the block runs on to the next `$$` and the `\[` lines inside it are taken for prose.
  const probe = source.includes("$$") ? source.replace(MATH_CLOSE_ID, (_, close: string, id: string) => close + " ".repeat(id.length)) : source
  const masked = maskMarkdownCode(probe)
  let out = ""
  let cursor = 0
  pattern.lastIndex = 0
  for (let match = pattern.exec(masked); match; match = pattern.exec(masked)) {
    const start = match.index
    const end = start + match[0].length
    // A match that swallowed a masked (opaque) region is not plain prose.
    if (source.slice(start, end) !== match[0]) continue
    const replacement = replace(match, source)
    if (replacement === null) {
      // Look again from the next character: a rejected opener may hide a real one inside it.
      pattern.lastIndex = start + 1
      continue
    }
    out += source.slice(cursor, start) + replacement
    cursor = end
  }
  return out + source.slice(cursor)
}

function lineBounds(source: string, start: number, end: number): { before: string; after: string } {
  const lineStart = source.lastIndexOf("\n", start - 1) + 1
  const newline = source.indexOf("\n", end)
  return { before: source.slice(lineStart, start), after: source.slice(end, newline < 0 ? source.length : newline) }
}

/** `\\(` is an escaped backslash before "(", not a delimiter; nor is a closer written `\\)`. */
function escapedDelimiter(match: RegExpExecArray, source: string): boolean {
  let backslashes = 0
  while (source[match.index - 1 - backslashes] === "\\") backslashes += 1
  return backslashes % 2 === 1 || match[1]!.endsWith("\\")
}

function displayMath(match: RegExpExecArray, source: string): string | null {
  const inner = match[1]!.trim()
  if (!inner || inner.includes("$") || escapedDelimiter(match, source)) return null
  const { before, after } = lineBounds(source, match.index, match.index + match[0].length)
  if (/^ {0,3}$/.test(before) && after.trim() === "") return `$$\n${inner}\n$$`
  // Mid-sentence "\[x\]" is inline math.
  return inner.includes("\n") ? null : `$${inner}$`
}

function inlineMath(match: RegExpExecArray, source: string): string | null {
  const inner = match[1]!.trim()
  return inner && !inner.includes("$") && !escapedDelimiter(match, source) ? `$${inner}$` : null
}

/**
 * LaTeX's own math delimiters, `\( … \)` and `\[ … \]`. Every parse reads them:
 * agents (Codex in particular) write them as often as dollars, and a literal
 * escaped parenthesis pair around text is far rarer than math.
 */
export function normalizeTexMathDelimiters(markdown: string): string {
  if (!markdown.includes("\\[") && !markdown.includes("\\(")) return markdown
  const display = replaceInProse(markdown, DISPLAY_MATH, displayMath)
  return replaceInProse(display, INLINE_MATH, inlineMath)
}

/** Rewrite chat-tool Markdown conventions into the dialect the Underleaf parser reads. */
export function normalizeChatMarkdown(markdown: string): string {
  const withoutComments = markdown.includes("<!--") ? replaceInProse(markdown, HTML_COMMENT, () => "") : markdown
  return normalizeTexMathDelimiters(withoutComments)
}
