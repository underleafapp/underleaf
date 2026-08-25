import type { Value } from "platejs"

import { deserializeHtml } from "@platejs/core"
import { createStaticEditor, serializeHtml } from "platejs/static"

import { StaticEditorKit } from "@/editor/static-editor-kit"

function createHtmlEditor(value?: Value) {
  return createStaticEditor({ plugins: StaticEditorKit, ...(value ? { value } : {}) })
}

/** Plate value → HTML via the static renderer for the kit's plugins.
 * Slate-internal attributes are stripped (including highlighter metadata);
 * `data-block-id` is kept so exported HTML preserves Underleaf node identity. */
export async function plateToHtml(value: Value): Promise<string> {
  const editor = createHtmlEditor(value)
  const html = await serializeHtml(editor, {
    stripClassNames: true,
    preserveClassNames: [],
    stripDataAttributes: true,
  })
  return html.replace(/ data-slate-[a-z-]+="[^"]*"/g, "")
}

/** HTML → Plate value, deserialized against the kit's plugin configuration. */
export function htmlToPlateValue(html: string): Value {
  const editor = createHtmlEditor()
  return deserializeHtml(editor, { element: html }) as unknown as Value
}
