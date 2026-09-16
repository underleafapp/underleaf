import type { ClipboardEvent } from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown } from "./markdown-paste-heuristics"

function hasFiles(clipboard: DataTransfer): boolean {
  return clipboard.files.length > 0 || Array.from(clipboard.items).some((item) => item.kind === "file")
}

function hasNativeEditorFragment(clipboard: DataTransfer): boolean {
  return Array.from(clipboard.types).some((type) => /(?:plate|slate)-fragment/i.test(type))
}

/**
 * Browser clipboard APIs commonly add `text/html` even when the copied value
 * is just source text wrapped in divs/spans. Do not let those presentation-only
 * wrappers prevent the Markdown path; reserve native paste for markup that
 * actually represents formatting Plate can retain.
 */
function hasPreservableRichHtml(html: string): boolean {
  const value = html.trim()
  if (!value) return false

  // Structural blocks and inline marks whose semantics would be lost by using
  // text/plain. Plain div/p/br/span wrappers are intentionally absent.
  if (/<\/?\s*(?:a|b|blockquote|code|del|em|h[1-6]|i|img|kbd|li|mark|ol|pre|s|strong|sub|sup|table|tbody|td|th|thead|tr|u|ul)\b/i.test(value)) {
    return true
  }

  // A styled wrapper may carry a mark even when no semantic tag is present.
  return /\bstyle\s*=\s*["'][^"']*\b(?:background(?:-color)?|color|font-(?:family|size|style|weight)|text-decoration)\s*:/i.test(value)
}

function isSourceContext(editor: PlateEditor): boolean {
  if (!editor.selection) return false
  if (typeof editor.api?.above === "function") {
    const entry = editor.api.above({
      match: (node) => {
        const type = typeof (node as { type?: unknown }).type === "string" ? (node as { type: string }).type : ""
        return /(?:code|equation|math|mermaid|drawing|source)/i.test(type)
      },
    })
    if (entry) return true
  }
  const topLevelIndex = editor.selection.anchor.path[0]
  if (typeof topLevelIndex !== "number") return false
  const node = editor.children[topLevelIndex] as { type?: unknown } | undefined
  const type = typeof node?.type === "string" ? node.type : ""
  return /(?:code|equation|math|mermaid|drawing|source)/i.test(type)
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

function insertLiteral(editor: PlateEditor, text: string): void {
  const normalized = text.replace(/\r\n?/g, "\n")
  if (!normalized.includes("\n")) {
    editor.tf.withoutNormalizing(() => {
      if (editor.selection) editor.tf.insertText(normalized, { at: editor.selection })
      else editor.tf.insertText(normalized)
    })
    return
  }
  const lines = normalized.split("\n")
  const fragment = lines.map((line) => ({
    id: crypto.randomUUID(),
    type: "p",
    children: [{ text: line }],
  }))
  editor.tf.withoutNormalizing(() => {
    if (typeof editor.tf.insertFragment === "function") {
      if (editor.selection) editor.tf.insertFragment(fragment, { at: editor.selection })
      else editor.tf.insertFragment(fragment)
    } else {
      if (editor.selection) editor.tf.insertText(normalized, { at: editor.selection })
      else editor.tf.insertText(normalized)
    }
  })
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

  // MarkdownPlugin owns ordinary text paste on the visual surface, but source
  // blocks must remain literal. Handle this synchronously in the capture phase
  // so the Markdown parser cannot turn code/diagram source into paragraphs.
  if (isSourceContext(editor)) {
    const sourceText = clipboard.getData("text/plain")
    if (!sourceText) return false

    event.preventDefault()
    event.stopPropagation()
    insertLiteral(editor, sourceText)
    return true
  }

  if ((event.target as Element | null)?.closest?.("input, textarea, select")) return false

  const text = clipboard.getData("text/plain")
  const html = clipboard.getData("text/html")
  const hasExplicitMarkdown = Array.from(clipboard.types).some((type) => type.toLowerCase() === "text/markdown")
  // Preserve semantic HTML whenever available. Browsers add HTML wrappers
  // around ordinary source text, so that alone must not suppress conversion.
  if (!text || (hasPreservableRichHtml(html) && !hasExplicitMarkdown)) return false

  const markdown = hasExplicitMarkdown ? clipboard.getData("text/markdown") || text : text
  if (!isClearlyStructuredMarkdown(markdown) || hasUnsafeMarkdownPasteSyntax(markdown)) return false

  event.preventDefault()
  // This handler is installed in the container's capture phase. Once we take
  // ownership of an unambiguous Markdown paste, prevent Plate's later native
  // paste plugins from consuming the same clipboard event first.
  event.stopPropagation()
  const targetSelection = editor.selection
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
    insertLiteral(editor, text)
    return true
  }
  if (!nodes || nodes.length === 0) {
    insertLiteral(editor, text)
    return true
  }

  try {
    editor.tf.withoutNormalizing(() => {
      const isRangeValid = (sel: typeof editor.selection) => {
        if (!sel) return false
        if (typeof editor.api?.hasPath !== "function") return true
        try {
          return editor.api.hasPath(sel.anchor.path) && editor.api.hasPath(sel.focus.path)
        } catch {
          return false
        }
      }
      // The selection at paste time is authoritative. Async media
      // materialization can take long enough for the caret to move; using the
      // later selection would insert the original paste into an unrelated
      // block.
      const at = (isRangeValid(targetSelection) ? targetSelection : undefined) ??
        (isRangeValid(editor.selection) ? editor.selection : undefined)
      if (at) editor.tf.insertNodes(nodes as Value, { at, select: true })
      else editor.tf.insertNodes(nodes as Value, { select: true })
    })
    return true
  } catch {
    // The clipboard has already been intercepted, so preserve the original
    // input rather than losing it if a plugin rejects the parsed fragment.
    insertLiteral(editor, text)
    return true
  }
}
