import type { Value } from "platejs"
import { createMarkdownCodec } from "@underleaf/document-export/markdown"
import { createUnderleafMarkdownCodec } from "@underleaf/document-export/underleaf-markdown"
import {
  MarkdownAssetError,
  type MarkdownImportOptions,
  materializeMarkdownImages,
} from "./markdown-assets"
import { StaticEditorKit } from "@/editor/static-editor-kit"

const codec = createMarkdownCodec({ plugins: StaticEditorKit })
/** The Underleaf Markdown dialect: the same parser backs agent writes (insertMarkdown) and paste. */
export const underleafMarkdown = createUnderleafMarkdownCodec({ plugins: StaticEditorKit })
export const plateToMarkdown = codec.plateToMarkdown
export const markdownToPlateValue = codec.markdownToPlateValue
export const markdownPasteToPlateValue = codec.markdownPasteToPlateValue
export const validateMarkdownValue = codec.validate
export { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown } from "@underleaf/document-export/markdown"
export type { PlateToMarkdownOptions } from "@underleaf/document-export/markdown"
export { MarkdownAssetError }
export type { MarkdownImportOptions }
export { materializeMarkdownImages }

export async function importMarkdownToPlateValue(
  markdown: string,
  draftId: string,
  signal?: AbortSignal,
  options: MarkdownImportOptions = {},
): Promise<Value> {
  const value = markdownToPlateValue(markdown)
  if (options.materialize !== false) await materializeMarkdownImages(value, draftId, signal)
  return value
}

export const PlateMarkdownCodec = Object.freeze({
  serialize: plateToMarkdown,
  deserialize: markdownToPlateValue,
  deserializeFragment: markdownPasteToPlateValue,
  pasteMarkdown: underleafMarkdown.pasteMarkdown,
  import: importMarkdownToPlateValue,
  materializeMedia: materializeMarkdownImages,
  validate: validateMarkdownValue,
})
