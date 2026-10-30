import type { DocumentChecker } from "@underleaf/application-core/check"

/**
 * Cloud operations route port for the shared document check. Loaded on first
 * use, like the Markdown expander, so requests that never write skip it.
 */
export const documentChecker: DocumentChecker = async (content, publishing) => {
  const { checkDocument } = await import("@underleaf/document-export/document-check")
  return checkDocument(content, publishing)
}
