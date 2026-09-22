import type { ClipboardEvent } from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { hasLikelyMarkdownRecoveryHazard, hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown, normalizePastedMathArtifacts } from "./markdown-paste-heuristics"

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
    return clipboard.getData(type) || ""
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
  return value.replace(/\r\n?/g, "\n").trim()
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

function sourceContextType(editor: PlateEditor): string | null {
  if (!editor.selection) return null
  if (typeof editor.api?.above === "function") {
    try {
      const entry = editor.api.above({
        match: (node) => /(?:code|equation|math|mermaid|drawing|source)/i.test(
          typeof (node as { type?: unknown }).type === "string" ? (node as { type: string }).type : "",
        ),
      })
      const node = Array.isArray(entry) ? entry[0] : entry
      const type = typeof (node as { type?: unknown } | undefined)?.type === "string"
        ? (node as { type: string }).type
        : ""
      if (type && /(?:code|equation|math|mermaid|drawing|source)/i.test(type)) return type
    } catch {
      // Clipboard events can race with a selection normalization or unmount.
      // Fall through to the best-effort top-level check instead of rejecting
      // the paste handler from a stale editor API.
    }
  }
  const anchorPath = editor.selection.anchor?.path
  if (!Array.isArray(anchorPath)) return null
  const topLevelIndex = anchorPath[0]
  if (typeof topLevelIndex !== "number") return null
  const node = editor.children[topLevelIndex] as { type?: unknown } | undefined
  const type = typeof node?.type === "string" ? node.type : ""
  return /(?:code|equation|math|mermaid|drawing|source)/i.test(type) ? type : null
}

function editorIds(editor: PlateEditor): Set<string> {
  const ids = new Set<string>()
  const visit = (value: unknown) => {
    if (!value || typeof value !== "object") return
    const node = value as { id?: unknown; children?: unknown }
    if (typeof node.id === "string") ids.add(node.id)
    if (Array.isArray(node.children)) node.children.forEach(visit)
  }
  editor.children.forEach(visit)
  return ids
}

function nextFragmentId(usedIds: Set<string>): string {
  const base = crypto.randomUUID()
  if (!usedIds.has(base)) {
    usedIds.add(base)
    return base
  }
  let suffix = 1
  while (usedIds.has(base + "-" + suffix)) suffix += 1
  const id = base + "-" + suffix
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
  const usedIds = editorIds(editor)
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

/**
 * Intercept only unambiguously structured Markdown. Presentation-only HTML
 * wrappers still use the Markdown path; semantically rich clipboard data and
 * native Plate fragments keep their default behaviour, while source nodes
 * always receive literal text.
 */
export async function handleMarkdownPaste(
  event: ClipboardEvent<HTMLDivElement>,
  editor: PlateEditor,
  draftId?: string,
): Promise<boolean> {
  const clipboard = event.clipboardData
  if (!clipboard || hasFiles(clipboard) || hasNativeEditorFragment(clipboard)) return false
  if ((event.target as Element | null)?.closest?.("input, textarea, select")) return false

  // MarkdownPlugin owns ordinary text paste on the visual surface, but source
  // blocks must remain literal. Handle this synchronously in the capture phase
  // so the Markdown parser cannot turn code/diagram source into paragraphs.
  const sourceType = sourceContextType(editor)
  if (sourceType) {
    const sourceText = getClipboardData(clipboard, "text/plain") || getClipboardData(clipboard, "text/markdown")
    if (!sourceText) return false

    event.preventDefault()
    event.stopPropagation()
    insertLiteral(editor, sourceText, undefined, /^code_(?:block|line)$/i.test(sourceType) ? "code_line" : null)
    return true
  }

  const html = getClipboardData(clipboard, "text/html")
  const hasExplicitMarkdown = Array.from(clipboard.types).some((type) => isClipboardType(type, "text/markdown"))
  const explicitMarkdown = hasExplicitMarkdown ? getClipboardData(clipboard, "text/markdown") : ""
  const rawText = explicitMarkdown || getClipboardData(clipboard, "text/plain")
  const text = normalizePastedMathArtifacts(rawText)
  const hasMathHtml = !hasExplicitMarkdown && hasClipboardMathMarkup(html)

  // Claim MathJax/KaTeX clipboard content synchronously. The codec is loaded
  // lazily below, but allowing the browser's native paste to run while that
  // import is pending would insert the duplicate visible/annotation text.
  if (hasMathHtml) {
    event.preventDefault()
    event.stopPropagation()
  }

  // Preserve semantic HTML whenever available. Browsers add HTML wrappers
  // around ordinary source text, so that alone must not suppress conversion.
  if (!text && !hasMathHtml) return false

  if (hasMathHtml) {
    const targetSelection = editor.selection?.anchor && editor.selection.focus
      ? {
          anchor: { ...editor.selection.anchor },
          focus: { ...editor.selection.focus },
        }
      : null
    let nodes: Value | null = null
    try {
      const { htmlToPlateClipboardValue } = await import("@/editor/export/html")
      nodes = htmlToPlateClipboardValue(html, editorIds(editor))
    } catch {
      nodes = null
    }
    if (!nodes || nodes.length === 0) {
      // The event is already owned by this handler. Preserve the available
      // plain-text flavor rather than losing a paste when an unusual HTML
      // math wrapper cannot be decoded.
      insertLiteral(editor, text || clipboardHtmlTextFallback(html))
      return true
    }
    try {
      if (draftId) {
        await (await import("@/editor/export/markdown")).PlateMarkdownCodec.materializeMedia(nodes, draftId).catch(() => undefined)
      }
      editor.tf.withoutNormalizing(() => {
        const at = insertionSelection(editor, targetSelection) ?? undefined
        if (at) editor.tf.insertNodes(nodes as Value, { at, select: true })
        else editor.tf.insertNodes(nodes as Value, { select: true })
      })
      return true
    } catch {
      insertLiteral(editor, text || clipboardHtmlTextFallback(html))
      return true
    }
  }

  if (!text || (hasPreservableRichHtml(html, text) && !hasExplicitMarkdown)) return false

  const markdown = explicitMarkdown || text
  const isStructuredMarkdown = isClearlyStructuredMarkdown(markdown)
  const hasUnsafeSyntax = hasUnsafeMarkdownPasteSyntax(markdown)
  if (!isStructuredMarkdown || hasUnsafeSyntax) {
    // Plate's native Markdown/MDX recovery can truncate malformed JSX-like
    // source (for example C headers) and can reinterpret raw HTML. Once rich
    // HTML has been ruled out, literal insertion is the lossless fallback for
    // unsafe content and any multiline plain-text payload.
    if (hasUnsafeSyntax || /[\r\n]/.test(text) || (!isStructuredMarkdown && hasLikelyMarkdownRecoveryHazard(markdown))) {
      event.preventDefault()
      event.stopPropagation()
      insertLiteral(editor, text)
      return true
    }
    return false
  }

  event.preventDefault()
  // This handler is installed in the container's capture phase. Once we take
  // ownership of an unambiguous Markdown paste, prevent Plate's later native
  // paste plugins from consuming the same clipboard event first.
  event.stopPropagation()
  const targetSelection = editor.selection?.anchor && editor.selection.focus
    ? {
        anchor: { ...editor.selection.anchor },
        focus: { ...editor.selection.focus },
      }
    : null
  let nodes: Value | null = null
  try {
    const { PlateMarkdownCodec } = await import("@/editor/export/markdown")
    nodes = PlateMarkdownCodec.deserializeFragment(markdown, editorIds(editor))
    if (nodes && draftId) {
      // Use the same asset materializer as .md imports. Failure is non-fatal:
      // the parsed document is still inserted with its original image URL so
      // a bad network response never discards the user's pasted text.
      await PlateMarkdownCodec.materializeMedia(nodes, draftId).catch(() => undefined)
    }
  } catch {
    insertLiteral(editor, text, targetSelection)
    return true
  }
  if (!nodes || nodes.length === 0) {
    insertLiteral(editor, text, targetSelection)
    return true
  }

  try {
    editor.tf.withoutNormalizing(() => {
      // The selection at paste time is authoritative. Async media
      // materialization can take long enough for the caret to move; using the
      // later selection would insert the original paste into an unrelated
      // block.
      const at = insertionSelection(editor, targetSelection) ?? undefined
      if (at) editor.tf.insertNodes(nodes as Value, { at, select: true })
      else editor.tf.insertNodes(nodes as Value, { select: true })
    })
    return true
  } catch {
    // The clipboard has already been intercepted, so preserve the original
    // input rather than losing it if a plugin rejects the parsed fragment.
    insertLiteral(editor, text, targetSelection)
    return true
  }
}
