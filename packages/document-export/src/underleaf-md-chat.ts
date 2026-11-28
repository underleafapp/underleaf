import { maskMarkdownCode } from "./markdown-syntax"

/**
 * Normalizations for Markdown written by chat tools and Claude Docs rather
 * than by an Underleaf agent. They are opt-in (`chatExport` parse option)
 * because they change what a few ordinary-looking characters mean:
 *
 * - HTML comments are dropped (the Markdown parser would otherwise show
 *   them as a stray paragraph of text).
 * - `\( ... \)` becomes inline math `$...$` and `\[ ... \]` becomes display
 *   math `$$ ... $$`, the delimiters chat tools emit for LaTeX.
 *
 * Code spans, code fences and math that is already delimited are left alone.
 */

const HTML_COMMENT = /<!--[\s\S]*?-->/g
const DISPLAY_MATH = /\\\[([\s\S]{1,5000}?)\\\]/g
const INLINE_MATH = /\\\(([^\n]{1,2000}?)\\\)/g

type Replacer = (match: RegExpExecArray, source: string) => string | null

/** Apply `replace` to every match that lies entirely in prose (not code or math). */
function replaceInProse(source: string, pattern: RegExp, replace: Replacer): string {
  const masked = maskMarkdownCode(source)
  let out = ""
  let cursor = 0
  pattern.lastIndex = 0
  for (let match = pattern.exec(masked); match; match = pattern.exec(masked)) {
    const start = match.index
    const end = start + match[0].length
    // A match that swallowed a masked (opaque) region is not plain prose.
    if (source.slice(start, end) !== match[0]) continue
    const replacement = replace(match, source)
    if (replacement === null) continue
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

function displayMath(match: RegExpExecArray, source: string): string | null {
  const inner = match[1]!.trim()
  if (!inner || inner.includes("$")) return null
  const { before, after } = lineBounds(source, match.index, match.index + match[0].length)
  if (/^ {0,3}$/.test(before) && after.trim() === "") return `$$\n${inner}\n$$`
  // Mid-sentence "\[x\]" is inline math.
  return inner.includes("\n") ? null : `$${inner}$`
}

function inlineMath(match: RegExpExecArray): string | null {
  const inner = match[1]!.trim()
  return inner && !inner.includes("$") ? `$${inner}$` : null
}

/** Rewrite chat-tool Markdown conventions into the dialect the Underleaf parser reads. */
export function normalizeChatMarkdown(markdown: string): string {
  if (!markdown.includes("<!--") && !markdown.includes("\\[") && !markdown.includes("\\(")) return markdown
  const withoutComments = replaceInProse(markdown, HTML_COMMENT, () => "")
  const display = replaceInProse(withoutComments, DISPLAY_MATH, displayMath)
  return replaceInProse(display, INLINE_MATH, (match) => inlineMath(match))
}
