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

/** Markdown → Plate value. Node ids are assigned by the editor's nodeId
 * plugin when the result is mounted into a document. */
export function markdownToPlateValue(markdown: string): Value {
  const editor = createMarkdownEditor()
  return editor.getApi(MarkdownPlugin).markdown.deserialize(markdown)
}
