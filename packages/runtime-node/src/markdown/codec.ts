import type { CompactReadRenderer } from "@underleaf/application-core/markdown"

/**
 * The Underleaf Markdown codec as an application port. The Plate-backed codec
 * is imported on first use so commands that never touch Markdown start fast.
 */
export const compactReadRenderer: CompactReadRenderer = {
  async render(nodes, context) {
    const { underleafMarkdown } = await import("@underleaf/document-export/headless-underleaf-markdown")
    return underleafMarkdown.serializeBlocks(nodes, { documentIds: context.documentIds })
  },
}
