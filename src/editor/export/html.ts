import { createHtmlCodec } from "@underleaf/document-export/html"
import { nodeChildren, nodeType } from "@underleaf/document-export/node-utils"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, findBibliography } from "@underleaf/document-core/references"
import { loadCitationStyle } from "@underleaf/document-core/citation-format"
import { StaticEditorKit } from "@/editor/static-editor-kit"

/** Bind shared serialization to the browser's complete static editor kit. */
const codec = createHtmlCodec({ plugins: StaticEditorKit })
export const plateToHtml: typeof codec.plateToHtml = async (value, options) => {
  const hasPlot = (node: unknown): boolean => nodeType(node) === "plot" || nodeChildren(node).some(hasPlot)
  const bibliography = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(findBibliography(value))
  await Promise.all([
    value.some(hasPlot) ? import("@/lib/markdown-parse").then(({ loadDocumentWasm }) => loadDocumentWasm()) : undefined,
    bibliography.success && bibliography.data.entries.length ? loadCitationStyle(bibliography.data.style ?? "ieee") : undefined,
  ])
  return codec.plateToHtml(value, options)
}
export const htmlToPlateValue = codec.htmlToPlateValue
export const htmlToPlateClipboardValue = codec.htmlToPlateClipboardValue
export const wrapHtmlDocument = codec.wrapHtmlDocument
