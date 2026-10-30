import type { CompactReadRenderer, ExpandedOperations, OperationExpander } from "@underleaf/application-core/markdown"

/**
 * The Underleaf Markdown codec as application ports. The Plate-backed codec
 * is imported on first use so commands that never touch Markdown start fast.
 */
export const compactReadRenderer: CompactReadRenderer = {
  async render(nodes, context) {
    const { underleafMarkdown } = await import("@underleaf/document-export/headless-underleaf-markdown")
    return underleafMarkdown.serializeBlocks(nodes, { documentIds: context.documentIds })
  },
}

export const markdownOperationExpander: OperationExpander = async (state, operations, operationId) => {
  const { expandMarkdownOperations } = await import("@underleaf/document-export/headless-underleaf-markdown")
  return expandMarkdownOperations(state, operations, operationId) as ExpandedOperations
}
