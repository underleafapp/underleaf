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

function isSourceContext(editor: PlateEditor): boolean {
  const topLevelIndex = editor.selection?.anchor.path[0]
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
  editor.tf.withoutNormalizing(() => {
    if (editor.selection) editor.tf.insertText(text, { at: editor.selection })
    else editor.tf.insertText(text)
  })
}

/**
 * Intercept only unambiguously structured, plaintext Markdown. Rich clipboard
 * data and native Plate fragments keep their default behaviour, while source
 * nodes always receive literal text.
 */
export async function handleMarkdownPaste(
  event: ClipboardEvent<HTMLDivElement>,
  editor: PlateEditor,
  draftId?: string,
): Promise<boolean> {
  const clipboard = event.clipboardData
  if (!clipboard || hasFiles(clipboard) || hasNativeEditorFragment(clipboard) || isSourceContext(editor)) return false

  const text = clipboard.getData("text/plain")
  const html = clipboard.getData("text/html")
  const hasExplicitMarkdown = Array.from(clipboard.types).some((type) => type.toLowerCase() === "text/markdown")
  // Preserve rich HTML whenever available. An explicit Markdown MIME type is
  // the sole exception because it describes the author's intended source.
  if (!text || (html.trim() && !hasExplicitMarkdown)) return false

  const markdown = hasExplicitMarkdown ? clipboard.getData("text/markdown") || text : text
  if (!isClearlyStructuredMarkdown(markdown) || hasUnsafeMarkdownPasteSyntax(markdown)) return false

  event.preventDefault()
  let nodes: Value | null = null
  try {
    const { markdownPasteToPlateValue, materializeMarkdownImages } = await import("@/editor/export/markdown")
    nodes = markdownPasteToPlateValue(markdown, editorIds(editor))
    if (nodes && draftId) {
      // Use the same asset materializer as .md imports. Failure is non-fatal:
      // the parsed document is still inserted with its original image URL so
      // a bad network response never discards the user's pasted text.
      await materializeMarkdownImages(nodes, draftId).catch(() => undefined)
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
      if (editor.selection) editor.tf.insertNodes(nodes as Value, { at: editor.selection, select: true })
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
