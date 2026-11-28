import type { DocumentChecker } from "@underleaf/application-core/check"

/**
 * The shared document check as an application port. It is imported on first
 * use so commands that never write or check a document start fast.
 */
export const documentChecker: DocumentChecker = async (content, publishing) => {
  const { checkDocument } = await import("@underleaf/document-export/document-check")
  return checkDocument(content, publishing)
}
