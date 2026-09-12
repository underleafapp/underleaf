import type { Value } from "platejs"

import { deserializeHtml } from "@platejs/core"
import { serializeHtml } from "platejs/static"

import { createEditorCodecContext } from "./editor-codec-context"
import { canonicalizeForCodec } from "./document-ir"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "@/lib/fonts"
import { applyVariablesToValue } from "@/lib/templates/variables"

function createHtmlEditor(value?: Value) {
  return createEditorCodecContext(value).editor
}

export interface PlateToHtmlOptions {
  variables?: Array<{ key: string; value: string }>
}

/** Plate value → HTML via the static renderer for the kit's plugins.
 * Slate-internal attributes are stripped (including highlighter metadata);
 * `data-block-id` is kept so exported HTML preserves Underleaf node identity. */
export async function plateToHtml(value: Value, options?: PlateToHtmlOptions): Promise<string> {
  const transformedValue = options?.variables ? applyVariablesToValue(value, options.variables) : value
  const editor = createHtmlEditor(canonicalizeForCodec(transformedValue))
  const html = await serializeHtml(editor, {
    stripClassNames: true,
    preserveClassNames: [],
    stripDataAttributes: true,
  })
  return html.replace(/ data-slate-[a-z-]+="[^"]*"/g, "")
}

import { ensureContentIds } from "@underleaf/document-core"

export interface PlateToHtmlDocumentOptions {
  title?: string
  fontFamily?: string
}

function escapeHtmlText(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!)
}

/** Wraps a body HTML fragment into a complete standalone HTML document with typography & styling. */
export function wrapHtmlDocument(bodyHtml: string, options: PlateToHtmlDocumentOptions = {}): string {
  const title = options.title || "Document"
  // Persisted font values are untrusted document data. Only emit a family
  // from the bundled catalog; never interpolate arbitrary CSS into <style>.
  const font = resolveFontFamily(options.fontFamily) ?? DEFAULT_FONT_FAMILY
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtmlText(title)}</title>
  <style>
    body {
      font-family: "${escapeHtmlText(font)}";
      line-height: 1.6;
      color: #1e293b;
      max-width: 800px;
      margin: 2rem auto;
      padding: 0 1.5rem;
    }
    h1, h2, h3, h4, h5, h6 { color: #0f172a; margin-top: 1.5em; margin-bottom: 0.5em; font-weight: 600; }
    p { margin: 0.75em 0; }
    blockquote { border-left: 3px solid #3b82f6; padding-left: 1rem; margin: 1rem 0; color: #475569; background: #f8fafc; padding: 0.75rem 1rem; border-radius: 0 4px 4px 0; }
    code { font-family: ui-monospace, monospace; background: #f1f5f9; padding: 0.2em 0.4em; border-radius: 4px; font-size: 0.9em; }
    pre code { background: none; padding: 0; }
    pre { background: #0f172a; color: #f8fafc; padding: 1rem; border-radius: 6px; overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
    th, td { border: 1px solid #e2e8f0; padding: 0.5rem 0.75rem; text-align: left; }
    th { background: #f8fafc; font-weight: 600; }
    img { max-width: 100%; height: auto; border-radius: 4px; }
    hr { border: none; border-top: 1px solid #e2e8f0; margin: 2rem 0; }
    a { color: #2563eb; text-decoration: underline; }
  </style>
</head>
<body>
${bodyHtml}
</body>
</html>`
}

/** HTML → Plate value, deserialized against the kit's plugin configuration. */
export function htmlToPlateValue(html: string): Value {
  const editor = createHtmlEditor()
  const val = deserializeHtml(editor, { element: html }) as unknown as Value
  return ensureContentIds(canonicalizeForCodec(val))
}
