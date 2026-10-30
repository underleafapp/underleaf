import type { ExpandedOperations, OperationExpander } from "@underleaf/application-core/markdown"

/**
 * Cloud operations route port for `insertMarkdown` / `replaceWithMarkdown`.
 * The Plate-backed codec is loaded on first use, so requests that carry no
 * Markdown operation never evaluate it.
 */
export const markdownOperationExpander: OperationExpander = async (state, operations, operationId) => {
  const { expandMarkdownOperations } = await import("@underleaf/document-export/headless-underleaf-markdown")
  return expandMarkdownOperations(state, operations, operationId) as ExpandedOperations
}
