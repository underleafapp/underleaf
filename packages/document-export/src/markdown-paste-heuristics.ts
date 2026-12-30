import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import remarkMdx from "remark-mdx"
import remarkParse from "remark-parse"
import { unified } from "unified"
import { visit } from "unist-util-visit"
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

function parseMarkdown(markdown: string) {
  try {
    return { tree: markdownParser.parse(markdown), mdxParseFailed: false }
  } catch {
    // MDX treats source-language angle brackets such as `<sys/wait.h>` as
    // JSX. If that interpretation fails, still inspect the payload as plain
    // Markdown so fenced code and other real structure are not lost.
    try {
      return { tree: fallbackMarkdownParser.parse(markdown), mdxParseFailed: true }
    } catch {
      // A malformed extension should never make this capture handler throw
      // while handling clipboard data.
      return { tree: null, mdxParseFailed: true }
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

/** Keep looking for structure after an unsafe node: a stray tag can be escaped. */
function inspectSyntax(markdown: string) {
  const { tree, mdxParseFailed } = parseMarkdown(markdown)
  let hasStructure = false
  let unsafe = !tree
  if (!tree) return { hasStructure, unsafe, recoveryHazard: true }
  // Mask opaque spans during the same visit for the source-based checks.
  let masked = ""
  let cursor = 0
  visit(tree, (node) => {
    if (STRUCTURAL_NODES.has(node.type)) hasStructure = true
    switch (node.type) {
      case "code":
      case "inlineCode":
      case "math":
      case "inlineMath": {
        const start = node.position?.start.offset
        const end = node.position?.end.offset
        if (start !== undefined && end !== undefined) {
          masked += markdown.slice(cursor, start) + markdown.slice(start, end).replace(/[^\r\n]/g, " ")
          cursor = end
        }
        break
      }
      case "mdxjsEsm":
      case "html":
      case "mdxFlowExpression":
      case "mdxTextExpression":
        unsafe = true
        break
      case "mdxJsxFlowElement":
      case "mdxJsxTextElement":
        if (node.name && ALLOWED_EXTENSION_TAG.test(node.name)) hasStructure = true
        else unsafe = true
        if (node.attributes.some(attribute =>
          attribute.type !== "mdxJsxAttribute" || (attribute.value !== null && typeof attribute.value === "object"))) unsafe = true
    }
  })
  // MDX alone disables indented code. Keep those lines opaque to the
  // plain-text checks even when MDX successfully parsed them as prose.
  const prose = !mdxParseFailed && /^(?: {4}| {0,3}\t)/m.test(markdown) && /import|export|</.test(markdown)
    ? maskMarkdownCode(markdown)
    : masked + markdown.slice(cursor)
  unsafe ||= (/import|export/.test(prose) && hasLikelyMdxEsm(prose)) ||
    (mdxParseFailed && (hasLikelyUnfinishedJsx(prose) || hasUnclosedMdxExpression(prose)))
  return { hasStructure, unsafe, get recoveryHazard() { return recoveryHazardInProse(prose) } }
}

// Keep the cache local to a paste. Preprocessing and HTML escaping often leave
// the input untouched, but changes to indentation can change the syntax.
export function createMarkdownPasteInspector() {
  const cache = new Map<string, ReturnType<typeof inspectSyntax>>()
  function inspect(source: string) {
    let result = cache.get(source)
    if (!result) {
      result = inspectSyntax(source)
      cache.set(source, result)
    }
    return result
  }
  function structured(source: string) {
    const text = source.replace(/\r\n?/g, "\n").trim()
    // Ordinary one-line headings/lists are ambiguous; extension tags are explicit.
    return (text.includes("\n") || /<\/?(?:callout|underleaf-[a-z0-9-]+)\b/i.test(text)) && inspect(text).hasStructure
  }
  return {
    structured,
    unsafe: (source: string) => inspect(source).unsafe,
    recoveryHazard: (source: string) => cache.get(source)?.recoveryHazard ?? hasLikelyMarkdownRecoveryHazard(source),
  }
}

export function isClearlyStructuredMarkdown(markdown: string): boolean {
  return createMarkdownPasteInspector().structured(markdown)
}

export function hasUnsafeMarkdownPasteSyntax(markdown: string): boolean {
  return inspectSyntax(markdown).unsafe
}

/**
 * Markdown with a stray HTML tag (a `<kbd>` in a README) is still Markdown: the common inline tags become
 * their Markdown marks and any other tag is escaped to show as text, outside code and math. Without this, one
 * tag made the whole paste literal text, headings and lists included.
 */
export function tameRawHtml(markdown: string): string {
  if (!markdown.includes("<")) return markdown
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
  return recoveryHazardInProse(maskMarkdownCode(markdown))
}

function recoveryHazardInProse(prose: string): boolean {
  return MDX_RECOVERY_HAZARD.test(prose.replace(/<(?:https?|mailto):[^>]*>/gi, ""))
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
  if (!text.includes("\\frac")) return text
  return text.replace(/(\d+)\s*[\/⁄]\s*(\d+)(\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\})/g, (match, numerator: string, denominator: string, expression: string, texNumerator: string, texDenominator: string, offset: number) => {
    if (isInsideDelimitedMath(text, offset)) return match
    if (numerator !== texNumerator.trim() || denominator !== texDenominator.trim()) return match
    return `$${expression}$`
  })
}

/** Repair `A→BCA\to BC`-style clipboard duplication when HTML annotations are unavailable. */
function normalizeDuplicatedLatexMath(text: string): string {
  let result = ""
  let cursor = 0
  LATEX_DUPLICATE_COMMAND.lastIndex = 0
  let command: RegExpExecArray | null
  while ((command = LATEX_DUPLICATE_COMMAND.exec(text))) {
    const commandStart = command.index
    if (commandStart <= cursor || !isSourceMathCharacter(text[commandStart - 1])) continue
    const symbol = latexVisualForm(command[0])
    let firstEnd = LATEX_DUPLICATE_COMMAND.lastIndex
    if (!symbol) {
      // Unsupported commands cannot match. \text only has a visual form
      // once its argument closes, so don't render each partial argument.
      if (command[0] !== "\\text") continue
      firstEnd = text.indexOf("}", firstEnd) + 1
      if (!firstEnd) continue
    }
    if (isInsideDelimitedMath(text, commandStart)) continue

    const lineEnd = text.indexOf("\n", commandStart)
    const maxEnd = lineEnd < 0 ? Math.min(text.length, commandStart + 160) : lineEnd
    let visibleStart = commandStart
    let simplePrefix = true
    for (let sourceStart = commandStart - 1; sourceStart >= cursor && isSourceMathCharacter(text[sourceStart]); sourceStart--) {
      // Adjacent candidate splits share the same visible word. Scan it once,
      // backwards, instead of matching the entire preceding clipboard each time.
      let visibleEnd = sourceStart
      while (visibleEnd > 0 && /\s/.test(text[visibleEnd - 1])) visibleEnd--
      if (visibleEnd < visibleStart) {
        visibleStart = visibleEnd
        while (visibleStart > 0 && /[A-Za-z0-9₀-₉→←↔⇔⇒⇐≤≥≠∈∉∞ϵε±×÷]/.test(text[visibleStart - 1])) visibleStart--
      }
      simplePrefix &&= /[A-Za-z0-9₀-₉]/.test(text[sourceStart])
      if (visibleStart < cursor || visibleStart === visibleEnd) continue
      // In A→BCA\to BC, the arrow must come exactly one character after
      // the visible start. Reject other splits before rendering any suffix.
      const prefixLength = commandStart - sourceStart
      if (simplePrefix && prefixLength > visibleEnd - visibleStart) continue
      if (simplePrefix && symbol && text[visibleStart + prefixLength] !== symbol) continue
      const visible = text.slice(visibleStart, visibleEnd)
      if (symbol && !visible.includes(symbol)) continue
      for (let end = firstEnd; end <= maxEnd; end++) {
        // Read a whole control word: \ne and \neq have the same visual form.
        if (text[end - 1] === "\\") {
          if (!/[A-Za-z]/.test(text.charAt(end))) continue
          while (end < maxEnd && /[A-Za-z]/.test(text[end])) end++
          if (end === maxEnd && /[A-Za-z]/.test(text.charAt(end))) break
        }
        const expression = text.slice(sourceStart, end).trimEnd()
        const rendered = latexVisualForm(expression)
        if (!visible.startsWith(rendered)) break
        if (rendered !== visible) continue
        // Braces disappear in the visual form. Keep the closing group inside
        // the formula, and leave incomplete annotations as plain text.
        if (expression.split("{").length !== expression.split("}").length) continue
        result += text.slice(cursor, visibleStart) + `$${expression}$`
        cursor = end
        LATEX_DUPLICATE_COMMAND.lastIndex = end
        break
      }
      if (cursor > commandStart) break
    }
  }
  return result + text.slice(cursor)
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
  if (!text.includes("\\")) return text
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
