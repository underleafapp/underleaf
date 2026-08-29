import type { Value } from "platejs"

import { MarkdownPlugin } from "@platejs/markdown"
import { createStaticEditor } from "platejs/static"

import { StaticEditorKit } from "@/editor/static-editor-kit"

function createMarkdownEditor(value?: Value) {
  return createStaticEditor({ plugins: StaticEditorKit, ...(value ? { value } : {}) })
}
/** Plate value → Markdown. The serializer is driven by StaticEditorKit, so
 * every node with a markdown rule round trips without a custom bridge. */
export function plateToMarkdown(value: Value): string {
  const editor = createMarkdownEditor(value)
  return editor.getApi(MarkdownPlugin).markdown.serialize()
}

export function ensureContentIds(value: Value): Value {
  if (!Array.isArray(value) || value.length === 0) {
    return [{ id: crypto.randomUUID(), type: "p", children: [{ text: "" }] }]
  }
  return value.map((node) => {
    if (typeof node === "object" && node !== null) {
      const el = node as Record<string, unknown>
      return {
        ...el,
        id: typeof el.id === "string" && el.id.length > 0 ? el.id : crypto.randomUUID(),
        type: typeof el.type === "string" && el.type.length > 0 ? el.type : "p",
        children: Array.isArray(el.children) && el.children.length > 0 ? el.children : [{ text: "" }],
      }
    }
    return { id: crypto.randomUUID(), type: "p", children: [{ text: "" }] }
  })
}

/** Markdown → Plate value. Node ids are assigned here so the parsed
 * content satisfies Underleaf's document schema contract immediately. */
export function markdownToPlateValue(markdown: string): Value {
  const editor = createMarkdownEditor()
  const val = editor.getApi(MarkdownPlugin).markdown.deserialize(markdown)
  return ensureContentIds(val)
}
