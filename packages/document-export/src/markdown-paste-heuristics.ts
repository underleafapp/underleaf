import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import remarkMdx from "remark-mdx"
import remarkParse from "remark-parse"
import { unified } from "unified"
import { CONTINUE, EXIT, visit } from "unist-util-visit"
import type { Node } from "unist"
import { mapMarkdownProse, maskMarkdownCode } from "./markdown-syntax"

/**
 * Parse clipboard Markdown with the same syntax families as the editor's
 * Markdown plugin. Keeping detection on the Markdown AST avoids the old
 * line-oriented regular expressions which misclassified tables, fences, and
 * extension tags based on their spelling rather than their syntax.
 *
 * This parser is intentionally parse-only. No compiler/plugin is run on
 * untrusted clipboard content, so parsing cannot execute MDX expressions.
 */
const markdownParser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkMdx)

const fallbackMarkdownParser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)

const ALLOWED_EXTENSION_TAG = /^(?:callout|underleaf-(?:mermaid|terminal|drawing|barchart|plot|toggle|pagebreak))$/
const MDX_RECOVERY_HAZARD = /<[^>\r\n]*[./][^>\r\n]*>/
const LATEX_BOX_COMMAND = /\\(?:boxed|fbox)\s*\{/g
const LATEX_DUPLICATE_COMMAND = /\\(?:to|rightarrow|leftarrow|Rightarrow|Leftarrow|leftrightarrow|epsilon|varepsilon|in|notin|leq|geq|neq|ne|mid|vert|frac|sqrt|sum|int|cup|cap|subset|subseteq|supset|supseteq|approx|times|cdot|pm|text)\b/g
const STRUCTURAL_NODES = new Set([
  "blockquote",
  "code",
  "heading",
  "inlineMath",
  "list",
  "math",
  "table",
  "thematicBreak",
])

interface AstNode extends Node {
  name?: unknown
  attributes?: Array<{ type: string; value?: unknown }>
}

function parseMarkdown(markdown: string): AstNode | null {
  try {
    return markdownParser.parse(markdown) as AstNode
  } catch {
    // MDX treats source-language angle brackets such as `<sys/wait.h>` as
    // JSX. If that interpretation fails, still inspect the payload as plain
    // Markdown so fenced code and other real structure are not lost.
    try {
      return fallbackMarkdownParser.parse(markdown) as AstNode
    } catch {
      // A malformed extension should never make this capture handler throw
      // while handling clipboard data.
      return null
    }
  }
}

function hasLikelyMdxEsm(markdown: string): boolean {
  // remark-mdx deliberately rejects malformed JavaScript in an import/export
  // line. Keep this narrow syntax check only for that parser-error fallback;
  // all structural detection and HTML/JSX detection is AST-based below.
  return /^\s*(?:import\s+(?:(?:[\w*\s{},]+from\s+)?['"][^'"]+['"]|['"][^'"]+['"])|export\s+(?:default|const|let|var|function|class|type|interface)\s)/m.test(markdown)
}

function hasLikelyUnfinishedJsx(markdown: string): boolean {
  // When remark-mdx rejects a malformed tag, the plain Markdown retry sees
  // only a paragraph and cannot report the unsafe JSX node. Keep source paths
  // such as `<sys/wait.h>` out of this check: a tag name must be followed by a
  // JSX boundary, not a path separator or filename extension.
  return markdown.split(/\r?\n/).some((line) => {
    const match = line.match(/<\s*([A-Za-z][A-Za-z0-9:_-]*)(?=\s|\/?>|\{|$)/)
    return Boolean(match)
  })
}

function hasUnclosedMdxExpression(markdown: string): boolean {
  let depth = 0
  for (const character of markdown) {
    if (character === "{") depth += 1
    if (character === "}" && depth > 0) depth -= 1
  }
  return depth > 0
}

function isAllowedExtension(node: AstNode): boolean {
  return (
    (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") &&
    typeof node.name === "string" &&
    ALLOWED_EXTENSION_TAG.test(node.name)
  )
}

/**
 * `<br>` is how other tools write a line break inside a table cell or a paragraph. Left as raw HTML it makes
 * the whole paste literal text (a table would arrive as `| a | b |` lines), so it becomes a space inside a
 * table row, where a cell cannot hold a break, and a Markdown hard break elsewhere. Code and math are untouched.
 */
export function normalizeBreakTags(markdown: string): string {
  if (!/<br\s*\/?>/i.test(markdown)) return markdown
  return mapMarkdownProse(markdown, (prose) =>
    prose
      .split("\n")
      .map((line) => (line.trimStart().startsWith("|") ? line.replace(/<br\s*\/?>/gi, " ") : line.replace(/<br\s*\/?>/gi, "  \n")))
      .join("\n"),
  )
}

/** A conservative detector for Markdown that contains real document structure. */
export function isClearlyStructuredMarkdown(markdown: string): boolean {
  const text = markdown.replace(/\r\n?/g, "\n").trim()
  if (!text) return false

  const tree = parseMarkdown(text)
  if (!tree) return false

  let hasStructure = false
  visit(tree, (node) => {
    const astNode = node as AstNode
    if (isAllowedExtension(astNode) || STRUCTURAL_NODES.has(astNode.type)) {
      hasStructure = true
      return EXIT
    }
    return CONTINUE
  })

  // A one-line heading/list is too easy to produce accidentally while typing
  // in another app. Preserve the previous paste contract: custom Underleaf
  // blocks are explicit and may stand alone; regular Markdown requires a
  // block boundary before we intercept clipboard data.
  return hasStructure && (text.includes("\n") || /<\/?(?:callout|underleaf-[a-z0-9-]+)\b/i.test(text))
}

/**
 * Raw HTML and executable MDX are literal pasted text. The only allowlisted
 * JSX is the serialized Underleaf extension set used by our Markdown codec.
 */
export function hasUnsafeMarkdownPasteSyntax(markdown: string): boolean {
  const prose = maskMarkdownCode(markdown)
  if (hasLikelyMdxEsm(prose)) return true

  // Invalid JavaScript-like prose (for example, "import raw materials") is
  // rejected by remark-mdx's Acorn parser. Re-parse it as plain Markdown so
  // ordinary English is not classified as executable content. A valid ESM
  // statement is already handled by the syntax check above.
  let mdxParseFailed = false
  try {
    markdownParser.parse(markdown)
  } catch {
    mdxParseFailed = true
  }
  if (mdxParseFailed && (hasLikelyUnfinishedJsx(prose) || hasUnclosedMdxExpression(prose))) return true

  const tree = parseMarkdown(markdown)
  if (!tree) return true

  let unsafe = false
  visit(tree, (node) => {
    const astNode = node as AstNode
    if (astNode.type === "mdxjsEsm" || astNode.type === "html") {
      unsafe = true
      return EXIT
    }
    if (astNode.type === "mdxFlowExpression" || astNode.type === "mdxTextExpression") {
      unsafe = true
      return EXIT
    }
    if (astNode.type === "mdxJsxFlowElement" || astNode.type === "mdxJsxTextElement") {
      if (!isAllowedExtension(astNode) || astNode.attributes?.some(attribute =>
        attribute.type !== "mdxJsxAttribute" || (attribute.value !== null && typeof attribute.value === "object"))) {
        unsafe = true
        return EXIT
      }
    }
    return CONTINUE
  })
  return unsafe
}

/**
 * Markdown with a stray HTML tag (a `<kbd>` in a README) is still Markdown: the common inline tags become
 * their Markdown marks and any other tag is escaped to show as text, outside code and math. Without this, one
 * tag made the whole paste literal text, headings and lists included.
 */
export function tameRawHtml(markdown: string): string {
  return mapMarkdownProse(markdown, (text) => text
    .replace(/<kbd>([^<`\n]*)<\/kbd>/gi, "`$1`")
    .replace(/<(strong|b)>([^<*\n]*)<\/\1>/gi, "**$2**")
    .replace(/<(em|i)>([^<*\n]*)<\/\1>/gi, "*$2*")
    .replace(/<(?!(?:https?|mailto):)(?=[A-Za-z/!?])/g, "\\<"))
}

/**
 * Detect source-like angle-bracket paths that MDX's incomplete-tag recovery
 * can truncate even though the plain Markdown AST has no unsafe HTML node.
 * This is intentionally separate from `hasUnsafeMarkdownPasteSyntax`: a
 * fenced code block containing the same text is safe to parse structurally.
 */
export function hasLikelyMarkdownRecoveryHazard(markdown: string): boolean {
  return MDX_RECOVERY_HAZARD.test(maskMarkdownCode(markdown).replace(/<(?:https?|mailto):[^>]*>/gi, ""))
}

function findBalancedBrace(text: string, openBrace: number): number {
  let depth = 0
  for (let index = openBrace; index < text.length; index += 1) {
    if (text[index] === "\\") {
      index += 1
      continue
    }
    if (text[index] === "{") depth += 1
    if (text[index] === "}") {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

function isInsideDelimitedMath(text: string, position: number): boolean {
  const before = text.slice(0, position)
  const displayDollars = before.match(/(?<!\\)\$\$/g)?.length ?? 0
  if (displayDollars % 2 === 1) return true
  const dollars = before.replace(/(?<!\\)\$\$/g, "").match(/(?<!\\)\$/g)?.length ?? 0
  if (dollars % 2 === 1) return true
  const inlineOpen = before.lastIndexOf("\\(")
  const inlineClose = before.lastIndexOf("\\)")
  if (inlineOpen > inlineClose) return true
  const displayOpen = before.lastIndexOf("\\[")
  const displayClose = before.lastIndexOf("\\]")
  return displayOpen > displayClose
}

function latexVisualForm(text: string): string {
  let value = text
    .replace(/\\text\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\(?:rightarrow|to)\b/g, "→")
    .replace(/\\(?:leftarrow)\b/g, "←")
    .replace(/\\(?:leftrightarrow)\b/g, "↔")
    .replace(/\\(?:Rightarrow)\b/g, "⇒")
    .replace(/\\(?:Leftarrow)\b/g, "⇐")
    .replace(/\\(?:epsilon|varepsilon)\b/g, "ϵ")
    .replace(/\\(?:in)\b/g, "∈")
    .replace(/\\(?:notin)\b/g, "∉")
    .replace(/\\(?:leq|le)\b/g, "≤")
    .replace(/\\(?:geq|ge)\b/g, "≥")
    .replace(/\\(?:neq|ne)\b/g, "≠")
    .replace(/\\(?:mid|vert)\b/g, "|")
    .replace(/\\_/g, "_")
    .replace(/\\(?:quad|qquad|,|;|!|:)\s*/g, " ")
    .replace(/[{}]/g, "")

  // Only compare commands whose visual spelling is known. Unknown TeX must
  // remain ordinary source text rather than being guessed into a formula.
  if (/\\[A-Za-z]/.test(value)) return ""
  return value.replace(/[_\s]/g, "")
}

function isSourceMathCharacter(character: string): boolean {
  return /[A-Za-z0-9₀-₉_\\^{}\/⁄]/.test(character)
}

/**
 * Math clipboard text sometimes duplicates a rendered fraction immediately
 * before its TeX annotation (`10/11\\frac{10}{11}`). Unlike an arrow, the
 * TeX form does not repeat a prefix after the visible fraction, so the
 * general duplicate matcher below cannot anchor it. Repair only exact simple
 * fractions and leave unmatched source untouched.
 */
function normalizeDuplicatedFractionMath(text: string): string {
  return text.replace(/(\d+)\s*[\/⁄]\s*(\d+)(\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\})/g, (match, numerator: string, denominator: string, expression: string, texNumerator: string, texDenominator: string, offset: number) => {
    if (isInsideDelimitedMath(text, offset)) return match
    if (numerator !== texNumerator.trim() || denominator !== texDenominator.trim()) return match
    return `$${expression}$`
  })
}

/** Repair `A→BCA\to BC`-style clipboard duplication when HTML annotations are unavailable. */
function normalizeDuplicatedLatexMath(text: string): string {
  const replacements: Array<{ start: number; end: number; expression: string }> = []
  LATEX_DUPLICATE_COMMAND.lastIndex = 0
  let command: RegExpExecArray | null
  while ((command = LATEX_DUPLICATE_COMMAND.exec(text))) {
    const commandStart = command.index
    if (isInsideDelimitedMath(text, commandStart)) continue

    const candidateStarts: number[] = []
    let candidate = commandStart - 1
    while (candidate >= 0 && isSourceMathCharacter(text[candidate])) {
      candidateStarts.push(candidate)
      candidate -= 1
    }

    const lineEnd = text.indexOf("\n", commandStart)
    const maxEnd = lineEnd < 0 ? Math.min(text.length, commandStart + 160) : lineEnd
    let found = false
    for (const sourceStart of candidateStarts) {
      const sourcePrefix = text.slice(0, sourceStart)
      const visibleMatch = sourcePrefix.match(/([A-Za-z0-9₀-₉→←↔⇔⇒⇐≤≥≠∈∉∞ϵε±×÷]+)\s*$/)
      if (!visibleMatch) continue
      const visible = visibleMatch[1]
      // The expression must start immediately after the visible duplicate;
      // the optional separator space is removed with that duplicate.
      const replacementStart = sourceStart - visibleMatch[0].length

      for (let end = commandStart + command[0].length; end <= maxEnd; end += 1) {
        const expression = text.slice(sourceStart, end).trimEnd()
        if (!expression || !/[\\]/.test(expression)) continue
        if (latexVisualForm(expression) !== visible.replace(/[_\s]/g, "")) continue
        if (replacements.some((entry) => replacementStart < entry.end && end > entry.start)) break
        replacements.push({ start: replacementStart, end, expression })
        found = true
        break
      }
      if (found) break
    }
  }

  if (replacements.length === 0) return text
  replacements.sort((left, right) => right.start - left.start)
  let result = text
  const applied: Array<{ start: number; end: number }> = []
  for (const replacement of replacements) {
    if (applied.some((other) => replacement.start < other.end && replacement.end > other.start)) continue
    result = `${result.slice(0, replacement.start)}$${replacement.expression}$${result.slice(replacement.end)}`
    applied.push(replacement)
  }
  return result
}

/**
 * Browsers often expose ChatGPT's copied math as visible Unicode followed by
 * the TeX annotation, for example `A→BC\\boxed{A\\to BC}`. The HTML path
 * can recover annotations exactly, but plain-text-only clipboards still need
 * a conservative repair. Only recognizable TeX commands with a matching
 * visible duplicate are promoted, and fenced or inline code is left
 * byte-for-byte unchanged.
 */
export function normalizePastedMathArtifacts(text: string): string {
  const normalizeSegment = (segment: string): string => {
    LATEX_BOX_COMMAND.lastIndex = 0
    let output = ""
    let cursor = 0
    let match: RegExpExecArray | null
    while ((match = LATEX_BOX_COMMAND.exec(segment))) {
      const start = match.index
      if (isInsideDelimitedMath(segment, start)) continue
      const openBrace = start + match[0].length - 1
      const closeBrace = findBalancedBrace(segment, openBrace)
      if (closeBrace < 0) break

      const before = segment.slice(0, start)
      const prefixMatch = before.match(/(?:^|[\s([{])([A-Za-z0-9₀-₉→←↔⇔⇒⇐≤≥≠∈∉∞ϵε±×÷]+)$/)
      const prefix = prefixMatch?.[1] ?? ""
      const expression = segment.slice(start, closeBrace + 1)
      const innerExpression = segment.slice(openBrace + 1, closeBrace)
      const hasMatchingDuplicate = Boolean(prefixMatch) && latexVisualForm(innerExpression) === prefix.replace(/[_\s]/g, "")
      if (!hasMatchingDuplicate) {
        output += segment.slice(cursor, closeBrace + 1)
        cursor = closeBrace + 1
        LATEX_BOX_COMMAND.lastIndex = cursor
        continue
      }
      const prefixStart = start - prefix.length

      output += segment.slice(cursor, prefixStart)
      output += `$${expression}$`
      cursor = closeBrace + 1
      LATEX_BOX_COMMAND.lastIndex = cursor
    }
    return normalizeDuplicatedLatexMath(normalizeDuplicatedFractionMath(output + segment.slice(cursor)))
  }

  return mapMarkdownProse(text, normalizeSegment)
}
