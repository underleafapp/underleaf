import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import remarkMdx from "remark-mdx"
import remarkParse from "remark-parse"
import { unified } from "unified"
import { CONTINUE, EXIT, visit } from "unist-util-visit"
import type { Node } from "unist"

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

const ALLOWED_EXTENSION_TAG = /^(?:callout|underleaf-[a-z0-9-]+)$/i
const MDX_RECOVERY_HAZARD = /<[^>\r\n]*[./][^>\r\n]*>/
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
  if (hasLikelyMdxEsm(markdown)) return true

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
  if (mdxParseFailed && (hasLikelyUnfinishedJsx(markdown) || hasUnclosedMdxExpression(markdown))) return true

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
      if (!isAllowedExtension(astNode)) {
        unsafe = true
        return EXIT
      }
    }
    return CONTINUE
  })
  return unsafe
}

/**
 * Detect source-like angle-bracket paths that MDX's incomplete-tag recovery
 * can truncate even though the plain Markdown AST has no unsafe HTML node.
 * This is intentionally separate from `hasUnsafeMarkdownPasteSyntax`: a
 * fenced code block containing the same text is safe to parse structurally.
 */
export function hasLikelyMarkdownRecoveryHazard(markdown: string): boolean {
  return MDX_RECOVERY_HAZARD.test(markdown) && !/<(?:https?|mailto):/i.test(markdown)
}
