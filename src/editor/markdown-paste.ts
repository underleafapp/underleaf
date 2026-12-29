import { pasteTableText } from './paste-table'
import type { PlateEditor } from "platejs/react"
import { isUrl } from 'platejs'
import type { TElement, Value } from "platejs"
import { collectNodeIds, nodeType, uniqueNodeId } from "./document/node-utils"
import { hasLikelyMarkdownRecoveryHazard, hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown, tameRawHtml, normalizeBreakTags, normalizePastedMathArtifacts } from "@underleaf/document-export/markdown-paste-heuristics"

import type { PasteRequest, PasteAction } from "./markdown-paste-capture"
import { preprocessMarkdown } from "@underleaf/document-export/underleaf-md-preprocess"
import { parseMarkdown } from "@/lib/markdown-parse"
import { citationKeysOf, hasBibliography, mergeBibtexIntoEditor } from "./markdown-paste-bibtex"
import { useDocumentStore } from "./document/store"
import { moveTitleBlockIntoCover } from "@/components/editor/opener-transforms"

/** A paste's front matter fills the document's title block (fields it names replace the ones there), as an agent's insertMarkdown does. */
function mergeFrontMatter(fields: Record<string, unknown>): void {
  useDocumentStore.getState().setPublishing((current) => ({ ...current, frontMatter: { ...(current.frontMatter ?? {}), ...fields } as typeof current.frontMatter }))
}

const SOURCE_NODE_PATTERN = /(?:code|equation|math|mermaid|drawing|source)/i

function normalizeClipboardCodeText(value: string): string {
  // Whitespace is left out of the comparison: an HTML document's textContent has no line breaks between its
  // blocks, so HTML of more than one block never matched its own plain text and lost every link and heading.
  return value.replace(/\s+/g, "")
}

function hasUnfaithfulCodeHtml(html: string, plainText: string): boolean {
  if (!plainText || !/<\/?\s*(?:pre|code)\b/i.test(html) || typeof DOMParser !== "function") return false
  try {
    const document = new DOMParser().parseFromString(html, "text/html")
    const htmlText = document.body?.textContent ?? ""
    return normalizeClipboardCodeText(htmlText) !== normalizeClipboardCodeText(plainText)
  } catch {
    return false
  }
}

/**
 * Browser clipboard APIs commonly add `text/html` even when the copied value
 * is just source text wrapped in divs/spans. Do not let those presentation-only
 * wrappers prevent the Markdown path; reserve native paste for markup that
 * actually represents formatting Plate can retain.
 */
function hasPreservableRichHtml(html: string, plainText = ""): boolean {
  const value = html.trim()
  if (!value) return false
  if (hasUnfaithfulCodeHtml(value, plainText)) return false

  // Structural blocks and inline marks whose semantics would be lost by using
  // text/plain. Plain div/p/br/span wrappers are intentionally absent.
  if (/<\/?\s*(?:a|b|blockquote|code|del|em|h[1-6]|i|img|kbd|li|mark|ol|pre|s|strong|sub|sup|table|tbody|td|th|thead|tr|u|ul)\b/i.test(value)) {
    return true
  }

  // A styled wrapper may carry a mark even when no semantic tag is present.
  return /\bstyle\s*=\s*["'][^"']*\b(?:background(?:-color)?|color|font-(?:family|size|style|weight)|text-decoration)\s*:/i.test(value)
}

/**
 * ChatGPT and other MathJax/KaTeX renderers put the visible glyphs and the
 * TeX annotation in the same clipboard HTML. That HTML is not one of the
 * semantic tags handled by the native Plate paste path, so detect it before
 * the first await lets this capture handler claim the event synchronously.
 */
function hasClipboardMathMarkup(html: string): boolean {
  return (
    /<\s*(?:math|mjx-container)\b/i.test(html) ||
    /<\s*annotation\b[^>]*application\/(?:x-)?(?:tex|latex)/i.test(html) ||
    /\bclass\s*=\s*["'][^"']*(?:\bkatex(?:[- ]|["'])|\bmjx-container\b|\bmath[-_ ]?(?:inline|display|block)\b)[^"']*["']/i.test(html) ||
    /\bdata-(?:math|latex|tex|formula)\s*=/i.test(html)
  )
}

function clipboardHtmlTextFallback(html: string): string {
  if (!html || typeof DOMParser !== "function") return ""
  try {
    const parsed = new DOMParser().parseFromString(html, "text/html")
    return normalizePastedMathArtifacts(parsed.body?.textContent ?? "")
  } catch {
    return ""
  }
}

function sourceContextType(editor: PlateEditor, selection = editor.selection): string | null {
  if (!selection) return null
  try {
    if (editor.api?.some?.({ at: selection, match: node => "text" in node && node.code === true })) return "inline_code"
  } catch { /* A stale selection must not reject a clipboard event. */ }
  if (typeof editor.api?.above === "function") {
    try {
      const entry = editor.api.above({
        at: selection.anchor,
        match: (node) => SOURCE_NODE_PATTERN.test(nodeType(node)),
      })
      const node = Array.isArray(entry) ? entry[0] : entry
      const type = nodeType(node)
      if (type && SOURCE_NODE_PATTERN.test(type)) return type
    } catch {
      // Clipboard events can race with a selection normalization or unmount.
      // Fall through to the best-effort top-level check instead of rejecting
      // the paste handler from a stale editor API.
    }
  }
  const anchorPath = selection.anchor?.path
  if (!Array.isArray(anchorPath)) return null
  const topLevelIndex = anchorPath[0]
  if (typeof topLevelIndex !== "number") return null
  const type = nodeType(editor.children[topLevelIndex])
  return SOURCE_NODE_PATTERN.test(type) ? type : null
}

function nextFragmentId(usedIds: Set<string>): string {
  const id = uniqueNodeId(usedIds)
  usedIds.add(id)
  return id
}

function isValidSelection(editor: PlateEditor, selection?: PlateEditor["selection"]): selection is NonNullable<PlateEditor["selection"]> {
  if (!selection) return false
  if (!selection.anchor || !selection.focus || !Array.isArray(selection.anchor.path) || !Array.isArray(selection.focus.path)) return false
  if (typeof editor.api?.hasPath !== "function") return true
  try {
    return editor.api.hasPath(selection.anchor.path) && editor.api.hasPath(selection.focus.path)
  } catch {
    return false
  }
}

function insertionSelection(editor: PlateEditor, preferred?: PlateEditor["selection"]): PlateEditor["selection"] {
  if (isValidSelection(editor, preferred)) return preferred
  if (isValidSelection(editor, editor.selection)) return editor.selection
  return null
}

/**
 * Blocks pasted into a table cell or a heading go in at the caret, as blocks of their own: the heading (or the
 * cell's paragraph) is split there. Slate's fragment insertion spread them over the following cells, dropping
 * the rest, or put them above the heading. A single paragraph, or a table pasted over cells, keeps the
 * ordinary path. Whether this handled it.
 */
function insertAsBlocksHere(editor: PlateEditor, nodes: Value, at: NonNullable<PlateEditor["selection"]>): boolean {
  if (nodes.length === 0 || typeof editor.api?.block !== "function" || typeof editor.tf.splitNodes !== "function") return false
  const single = nodes.length === 1 ? nodeType(nodes[0]) : null
  if (single === "p" || single === "table") return false
  let entry: ReturnType<typeof editor.api.block>
  try { entry = editor.api.block({ at: at.anchor }) } catch { return false }
  if (!entry) return false
  const [block, path] = entry
  const inCell = editor.api.above?.({ at: path, match: (node) => ["td", "th"].includes(nodeType(node)) }) !== undefined
  const heading = /^h[1-6]$/.test(nodeType(block))
  if (!inCell && !heading) return false
  const expanded = at.anchor.offset !== at.focus.offset || at.anchor.path.join() !== at.focus.path.join()
  if (expanded) editor.tf.delete({ at })
  const point = editor.selection?.anchor ?? at.anchor
  const empty = editor.api.isEmpty?.(block) === true
  let target = path
  if (empty) {
    editor.tf.removeNodes({ at: path })
  } else if (editor.api.isStart?.(point, path)) {
    target = path
  } else if (editor.api.isEnd?.(point, path)) {
    target = [...path.slice(0, -1), path[path.length - 1] + 1]
  } else {
    editor.tf.splitNodes({ at: point, always: true })
    target = [...path.slice(0, -1), path[path.length - 1] + 1]
  }
  editor.tf.insertNodes(nodes, { at: target, select: true })
  return true
}

function insertNodesAtSelection(
  editor: PlateEditor,
  nodes: Value,
  preferredSelection: PlateEditor["selection"],
): void {
  editor.tf.withoutNormalizing(() => {
    const at = insertionSelection(editor, preferredSelection) ?? undefined
    if (at && insertAsBlocksHere(editor, nodes, at)) return
    if (at && typeof editor.tf.insertFragment === "function") editor.tf.insertFragment(nodes, { at })
    else if (at) editor.tf.insertNodes(nodes, { at, select: true })
    else editor.tf.insertNodes(nodes, { select: true })
  })
}

function insertLiteral(
  editor: PlateEditor,
  text: string,
  preferredSelection?: PlateEditor["selection"],
  fragmentType: "p" | "code_line" | null = "p",
): void {
  const normalized = text.replace(/\r\n?/g, "\n")
  const selection = insertionSelection(editor, preferredSelection)
  const insertTextLiteral = () => {
    editor.tf.withoutNormalizing(() => {
      if (selection) editor.tf.insertText(normalized, { at: selection })
      else editor.tf.insertText(normalized)
    })
  }
  if (fragmentType === null || !normalized.includes("\n")) {
    insertTextLiteral()
    return
  }
  const lines = normalized.split("\n")
  const usedIds = collectNodeIds(editor.children)
  const fragment = lines.map((line) => ({
    id: nextFragmentId(usedIds),
    type: fragmentType,
    children: [{ text: line }],
  }))
  if (typeof editor.tf.insertFragment !== "function") {
    insertTextLiteral()
    return
  }
  try {
    editor.tf.withoutNormalizing(() => {
      if (selection) editor.tf.insertFragment(fragment, { at: selection })
      else editor.tf.insertFragment(fragment)
    })
  } catch {
    // A plugin may reject a fragment whose shape does not fit the current
    // selection. Preserve the bytes with a text transform as the last local
    // fallback instead of rejecting an already-intercepted paste event.
    insertTextLiteral()
  }
}

function hasImageNode(value: unknown): boolean {
  const stack: unknown[] = Array.isArray(value) ? [...value] : []
  while (stack.length > 0) {
    const node = stack.pop()
    if (!node || typeof node !== "object") continue
    const rec = node as Record<string, unknown>
    if (rec.type === "img") return true
    if (Array.isArray(rec.children)) stack.push(...rec.children)
  }
  return false
}

// Word, Google Docs and LibreOffice HTML (the cleaner itself loads on first such paste).
const OFFICE_HTML = /urn:schemas-microsoft-com:office|\bmso-|docs-internal-guid|content="LibreOffice|class="?Mso/i


/** Pick a paste format synchronously. Decoders run before any document mutation. */
export function planPaste({ editor, values, selection, claimPlainText }: PasteRequest): PasteAction | null {
  const plain = values.get("text/plain") ?? ""
  const explicitMarkdown = values.get("text/markdown") ?? ""
  const sourceType = sourceContextType(editor, selection)
  if (sourceType) {
    const source = plain || explicitMarkdown
    if (!source) return null
    return () => at => insertLiteral(editor, source, at, /^code_(?:block|line)$/i.test(sourceType) ? "code_line" : null)
  }
  const html = values.get("text/html") ?? ""
  const text = normalizeBreakTags(normalizePastedMathArtifacts(explicitMarkdown || plain))
  const literal = () => (at: PlateEditor["selection"]) => insertLiteral(editor, text, at)
  if (!html && !explicitMarkdown && text.includes("\t") && selection) {
    const tableAt = (at: NonNullable<PlateEditor["selection"]>) =>
      editor.api?.above?.<TElement>({ at: at.anchor, match: node => nodeType(node) === 'table' })
    const matrix = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(row => row.split('\t'))
    if (tableAt(selection) && matrix.every(row => row.length * matrix.length <= 10000)) {
      return () => at => {
        // The table may have moved or changed while the paste was pending.
        const table = at && tableAt(at)
        if (!at || !table) return
        const usedIds = collectNodeIds(editor.children)
        pasteTableText(editor, matrix, table[0], table[1], at.anchor.path, () => nextFragmentId(usedIds))
      }
    }
  }
  if (!explicitMarkdown && !html && isUrl(text)) return null
  if (!explicitMarkdown && html && OFFICE_HTML.test(html) && !hasClipboardMathMarkup(html)) {
    return async () => {
      const data = new DataTransfer()
      data.setData("text/html", (await import("./office-paste")).cleanOfficeHtml(html))
      data.setData("text/plain", text)
      return at => {
        editor.tf.withoutNormalizing(() => {
          if (at) editor.tf.select(at)
          editor.tf.insertData(data)
        })
      }
    }
  }
  if (!explicitMarkdown && (hasClipboardMathMarkup(html) || /\bdata-underleaf-node\s*=/.test(html))) {
    return async draftId => {
      const { htmlToPlateClipboardValue } = await import("@/editor/export/html")
      const nodes = htmlToPlateClipboardValue(html, collectNodeIds(editor.children))
      if (!nodes?.length) throw new Error("Empty math clipboard")
      return prepareFragment(editor, nodes, draftId)
    }
  }
  if (!text) {
    const source = values.get("text/rtf")
    if (html || !source?.startsWith("{\\rtf")) return null
    return async () => {
      const rtf = (await import("./office-paste")).rtfToText(source)
      return at => { if (rtf) insertLiteral(editor, rtf, at) }
    }
  }
  if (!explicitMarkdown && hasPreservableRichHtml(html, text)) return null
  let markdown = normalizeBreakTags(explicitMarkdown) || text
  const claim = claimPlainText && !html && !/[\r\n]/.test(markdown)
  if (claim && !isClearlyStructuredMarkdown(markdown) && !/[*_~`\[\]$]/.test(markdown)) return literal
  // Underleaf-only syntax ({#id}, @{key}, ```bibtex) is rewritten into plain
  // Markdown first, so the safety heuristics judge what the parser will see.
  const prepared = preprocessMarkdown(markdown)
  const isStructuredMarkdown = !!explicitMarkdown || claim || prepared.fences > 0 || isClearlyStructuredMarkdown(prepared.source)
  let hasUnsafeSyntax = hasUnsafeMarkdownPasteSyntax(prepared.source)
  if (hasUnsafeSyntax && isStructuredMarkdown) {
    // A stray tag in otherwise clear Markdown: keep the structure, show the tag as text.
    const tamed = tameRawHtml(markdown)
    const tamedPrepared = preprocessMarkdown(tamed)
    if (!hasUnsafeMarkdownPasteSyntax(tamedPrepared.source)) {
      markdown = tamed
      hasUnsafeSyntax = false
    }
  }
  if (!isStructuredMarkdown || hasUnsafeSyntax) {
    // Plate's native Markdown/MDX recovery can truncate malformed JSX-like
    // source (for example C headers) and can reinterpret raw HTML. Once rich
    // HTML has been ruled out, literal insertion is the lossless fallback for
    // unsafe content and any multiline plain-text payload.
    if (hasUnsafeSyntax || /[\r\n]/.test(text) || (!isStructuredMarkdown && hasLikelyMarkdownRecoveryHazard(markdown))) {
      return literal
    }
    return null
  }
  return async draftId => {
    const pasted = await parseMarkdown({
      markdown,
      existingIds: Array.from(collectNodeIds(editor.children)),
      citationKeys: citationKeysOf(editor.children),
      hasBibliography: hasBibliography(editor.children),
    })
    if (!pasted || (!pasted.nodes.length && !pasted.bibtexImports?.length && !pasted.frontMatter)) return literal()
    return prepareFragment(editor, pasted.nodes as Value, draftId, pasted.bibtexImports, pasted.frontMatter)
  }
}

async function prepareFragment(editor: PlateEditor, nodes: Value, draftId?: string,
  bibliography: string[] = [], frontMatter?: Record<string, unknown>) {
  if (draftId && hasImageNode(nodes)) {
    const { materializeMarkdownImages } = await import("@/editor/export/markdown-assets")
    await materializeMarkdownImages(nodes, draftId).catch(() => undefined)
  }
  return async (at: PlateEditor["selection"]) => {
    if (nodes.length) insertNodesAtSelection(editor, nodes, at)
    if (bibliography.length) await mergeBibtexIntoEditor(editor, bibliography)
    if (frontMatter) {
      mergeFrontMatter(frontMatter)
      moveTitleBlockIntoCover(editor, { overwrite: true, frontMatter })
    }
  }
}

export function pasteFallback({ editor, values }: PasteRequest, at: PlateEditor["selection"]) {
  const text = values.get("text/markdown") || values.get("text/plain")
  insertLiteral(editor, text ? normalizeBreakTags(normalizePastedMathArtifacts(text)) : clipboardHtmlTextFallback(values.get("text/html") ?? ""), at)
}
