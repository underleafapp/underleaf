import { pasteTableText } from './paste-table'
import type { ClipboardEvent } from "react"
import type { PlateEditor } from "platejs/react"
import { isUrl } from 'platejs'
import type { TElement, Value } from "platejs"
import { collectNodeIds, nodeType, uniqueNodeId } from "./document/node-utils"
import { hasLikelyMarkdownRecoveryHazard, hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown, tameRawHtml, normalizeBreakTags, normalizePastedMathArtifacts } from "@underleaf/document-export/markdown-paste-heuristics"

import { captureEditorTarget } from "./selection-target"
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

function hasFiles(clipboard: DataTransfer): boolean {
  return clipboard.files.length > 0 || Array.from(clipboard.items).some((item) => item.kind === "file")
}

function hasNativeEditorFragment(clipboard: DataTransfer): boolean {
  return Array.from(clipboard.types).some((type) => /(?:plate|slate)-fragment/i.test(type))
}

function isClipboardType(type: string, expected: string): boolean {
  return type.split(";", 1)[0].trim().toLowerCase() === expected
}

function getClipboardData(clipboard: DataTransfer, type: string): string {
  try {
    const actualType = Array.from(clipboard.types).find(candidate => isClipboardType(candidate, type))
    // NUL characters (from some apps' clipboards) are never text a document should keep.
    return ((actualType ? clipboard.getData(actualType) : "") || clipboard.getData(type) || "").replace(/\u0000/g, "")
  } catch {
    return ""
  }
}

/**
 * Browser clipboard APIs commonly add `text/html` even when the copied value
 * is just source text wrapped in divs/spans. Do not let those presentation-only
 * wrappers prevent the Markdown path; reserve native paste for markup that
 * actually represents formatting Plate can retain.
 */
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

/**
 * Intercept only unambiguously structured Markdown. Presentation-only HTML
 * wrappers still use the Markdown path; semantically rich clipboard data and
 * native Plate fragments keep their default behaviour, while source nodes
 * always receive literal text.
 */
// Word, Google Docs and LibreOffice HTML (the cleaner itself loads on first such paste).
const OFFICE_HTML = /urn:schemas-microsoft-com:office|\bmso-|docs-internal-guid|content="LibreOffice|class="?Mso/i

export async function handleMarkdownPaste(
  event: ClipboardEvent<HTMLDivElement>,
  editor: PlateEditor,
  draftId?: string,
  options: { target?: ReturnType<typeof captureEditorTarget>; claimPlainText?: boolean } = {},
): Promise<boolean> {
  const clipboard = event.clipboardData
  if (!clipboard || hasFiles(clipboard) || hasNativeEditorFragment(clipboard)) return false
  const target = event.target as Element | null
  if (editor.api?.isReadOnly?.() || target?.closest?.("input, textarea, select") || target?.closest?.("[contenteditable]")?.getAttribute("contenteditable") === "false") return false

  // Source blocks remain literal even when the codec was loaded asynchronously.
  const preferredSelection = options.target?.resolve() ?? editor.selection
  const sourceType = sourceContextType(editor, preferredSelection)
  if (sourceType) {
    const sourceText = getClipboardData(clipboard, "text/plain") || getClipboardData(clipboard, "text/markdown")
    if (!sourceText) return false

    event.preventDefault()
    event.stopPropagation()
    insertLiteral(editor, sourceText, preferredSelection, /^code_(?:block|line)$/i.test(sourceType) ? "code_line" : null)
    return true
  }

  const html = getClipboardData(clipboard, "text/html")
  if (/\bdata-(?:slate|plate)-fragment\s*=/i.test(html)) return false
  const hasExplicitMarkdown = Array.from(clipboard.types).some((type) => isClipboardType(type, "text/markdown"))
  const explicitMarkdown = hasExplicitMarkdown ? getClipboardData(clipboard, "text/markdown") : ""
  const rawText = explicitMarkdown || getClipboardData(clipboard, "text/plain")
  const text = normalizeBreakTags(normalizePastedMathArtifacts(rawText))
  // Distribute tab-separated values at the logical cell position, expanding
  // the destination and unmerging any cells covered by the rectangle.
  if (!html && !hasExplicitMarkdown && text.includes("\t") && preferredSelection) {
    const table = editor.api.above?.<TElement>({ at: preferredSelection.anchor, match: node => nodeType(node) === 'table' })
    const matrix = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(row => row.split('\t'))
    if (table && matrix.length * Math.max(...matrix.map(row => row.length)) <= 10000) {
      const usedIds = collectNodeIds(editor.children)
      event.preventDefault()
      event.stopPropagation()
      pasteTableText(editor, matrix, table[0], table[1], preferredSelection.anchor.path, () => nextFragmentId(usedIds))
      return true
    }
  }

  if (!hasExplicitMarkdown && !html && isUrl(text)) return false
  // Word, Google Docs and LibreOffice: their HTML is tidied first (real lists, headings, marks), then
  // read by the editor's own HTML paste.
  if (!hasExplicitMarkdown && html !== "" && OFFICE_HTML.test(html) && !hasClipboardMathMarkup(html)) {
    event.preventDefault()
    event.stopPropagation()
    const tracked = options.target ?? captureEditorTarget(editor)
    const cleaned = (await import("./office-paste")).cleanOfficeHtml(html)
    const at = tracked.resolve()
    const data = {
      types: ["text/html", "text/plain"],
      files: [],
      items: [],
      getData: (type: string) => (type === "text/html" ? cleaned : type === "text/plain" ? text : ""),
    } as unknown as DataTransfer
    editor.tf.withoutNormalizing(() => {
      if (isValidSelection(editor, at)) editor.tf.select(at)
      editor.tf.insertData(data)
    })
    return true
  }
  const hasMathHtml = !hasExplicitMarkdown && (hasClipboardMathMarkup(html) || /\bdata-underleaf-node\s*=/.test(html))

  // Claim MathJax/KaTeX clipboard content synchronously. The codec is loaded
  // lazily below, but allowing the browser's native paste to run while that
  // import is pending would insert the duplicate visible/annotation text.
  if (hasMathHtml) {
    event.preventDefault()
    event.stopPropagation()
  }

  // Preserve semantic HTML whenever available. Browsers add HTML wrappers
  // around ordinary source text, so that alone must not suppress conversion.
  if (!text && !hasMathHtml) {
    // A clipboard holding only RTF (some editors and terminals) would otherwise paste nothing.
    const rtfSource = html ? "" : getClipboardData(clipboard, "text/rtf")
    if (!rtfSource.startsWith("{\\rtf")) return false
    event.preventDefault()
    event.stopPropagation()
    const tracked = options.target ?? captureEditorTarget(editor)
    const rtf = (await import("./office-paste")).rtfToText(rtfSource)
    if (rtf) insertLiteral(editor, rtf, tracked.resolve())
    return true
  }

  if (hasMathHtml) {
    const tracked = options.target ?? captureEditorTarget(editor)
    try {
      let nodes: Value | null = null
      try {
        const { htmlToPlateClipboardValue } = await import("@/editor/export/html")
        nodes = htmlToPlateClipboardValue(html, collectNodeIds(editor.children))
      } catch {
        nodes = null
      }
      if (!nodes || nodes.length === 0) {
        // The event is already owned by this handler. Preserve the available
        // plain-text flavor rather than losing a paste when an unusual HTML
        // math wrapper cannot be decoded.
        if (tracked.hadSelection && !tracked.resolve()) return true
        insertLiteral(editor, text || clipboardHtmlTextFallback(html), tracked.resolve())
        return true
      }
      try {
        if (draftId) {
          await (await import("@/editor/export/markdown-assets")).materializeMarkdownImages(nodes, draftId).catch(() => undefined)
        }
        if (tracked.hadSelection && !tracked.resolve()) return true
        insertNodesAtSelection(editor, nodes, tracked.resolve())
        return true
      } catch {
        if (tracked.hadSelection && !tracked.resolve()) return true
        insertLiteral(editor, text || clipboardHtmlTextFallback(html), tracked.resolve())
        return true
      }
    } finally { if (!options.target) tracked.release() }
  }

  if (!text || (hasPreservableRichHtml(html, text) && !hasExplicitMarkdown)) return false

  let markdown = normalizeBreakTags(explicitMarkdown) || text
  // Single-line inline Markdown previously belonged to Plate's native parser.
  // Preserve the literal paragraph-per-line fallback for ambiguous multiline prose.
  const claimPlainText = options.claimPlainText === true && !html && !/[\r\n]/.test(markdown)
  if (claimPlainText && !isClearlyStructuredMarkdown(markdown) && !/[*_~`\[\]$]/.test(markdown)) {
    event.preventDefault()
    event.stopPropagation()
    insertLiteral(editor, text, preferredSelection)
    return true
  }
  // Underleaf-only syntax ({#id}, @{key}, ```bibtex) is rewritten into plain
  // Markdown first, so the safety heuristics judge what the parser will see.
  let prepared = preprocessMarkdown(markdown)
  const isStructuredMarkdown = !!explicitMarkdown || claimPlainText || prepared.fences.length > 0 || isClearlyStructuredMarkdown(prepared.source)
  let hasUnsafeSyntax = hasUnsafeMarkdownPasteSyntax(prepared.source)
  if (hasUnsafeSyntax && isStructuredMarkdown) {
    // A stray tag in otherwise clear Markdown: keep the structure, show the tag as text.
    const tamed = tameRawHtml(markdown)
    const tamedPrepared = preprocessMarkdown(tamed)
    if (!hasUnsafeMarkdownPasteSyntax(tamedPrepared.source)) {
      markdown = tamed
      prepared = tamedPrepared
      hasUnsafeSyntax = false
    }
  }
  if (!isStructuredMarkdown || hasUnsafeSyntax) {
    // Plate's native Markdown/MDX recovery can truncate malformed JSX-like
    // source (for example C headers) and can reinterpret raw HTML. Once rich
    // HTML has been ruled out, literal insertion is the lossless fallback for
    // unsafe content and any multiline plain-text payload.
    if (hasUnsafeSyntax || /[\r\n]/.test(text) || (!isStructuredMarkdown && hasLikelyMarkdownRecoveryHazard(markdown))) {
      event.preventDefault()
      event.stopPropagation()
      insertLiteral(editor, text, preferredSelection)
      return true
    }
    return false
  }

  event.preventDefault()
  // This handler is installed in the container's capture phase. Once we take
  // ownership of an unambiguous Markdown paste, prevent Plate's later native
  // paste plugins from consuming the same clipboard event first.
  event.stopPropagation()
  const tracked = options.target ?? captureEditorTarget(editor)
  try {
    let nodes: Value | null = null
    let bibtexImports: string[] = []
    let frontMatter: Record<string, unknown> | undefined
    try {
      // `isStructuredMarkdown` and `hasUnsafeSyntax` were settled above: this is Markdown to parse.
      const pasted = await parseMarkdown({
        markdown,
        existingIds: Array.from(collectNodeIds(editor.children)),
        citationKeys: citationKeysOf(editor.children),
        hasBibliography: hasBibliography(editor.children),
      })
      nodes = (pasted?.nodes as Value | undefined) ?? null
      bibtexImports = pasted?.bibtexImports ?? []
      frontMatter = pasted?.frontMatter
      if (nodes && draftId && hasImageNode(nodes)) {
        // Use the same asset materializer as .md imports. Failure is non-fatal:
        // the parsed document is still inserted with its original image URL so
        // a bad network response never discards the user's pasted text.
        const { materializeMarkdownImages } = await import("@/editor/export/markdown-assets")
        await materializeMarkdownImages(nodes, draftId).catch(() => undefined)
      }
    } catch {
      if (tracked.hadSelection && !tracked.resolve()) return true
      insertLiteral(editor, text, tracked.resolve())
      return true
    }
    if (!nodes || (nodes.length === 0 && bibtexImports.length === 0 && !frontMatter)) {
      if (tracked.hadSelection && !tracked.resolve()) return true
      insertLiteral(editor, text, tracked.resolve())
      return true
    }

    try {
      // The selection at paste time is authoritative. Async media
      // materialization can take long enough for the caret to move; using the
      // later selection would insert the original paste into an unrelated block.
      if (tracked.hadSelection && !tracked.resolve()) return true
      if (nodes.length > 0) insertNodesAtSelection(editor, nodes, tracked.resolve())
      mergeBibtexIntoEditor(editor, bibtexImports)
      if (frontMatter) {
        mergeFrontMatter(frontMatter)
        // A document with a cover block has no title block: the pasted title and authors go on the cover instead.
        moveTitleBlockIntoCover(editor, { overwrite: true, frontMatter })
      }
      return true
    } catch {
      // The clipboard has already been intercepted, so preserve the original
      // input rather than losing it if a plugin rejects the parsed fragment.
      if (tracked.hadSelection && !tracked.resolve()) return true
      insertLiteral(editor, text, tracked.resolve())
      return true
    }
  } finally { if (!options.target) tracked.release() }
}
