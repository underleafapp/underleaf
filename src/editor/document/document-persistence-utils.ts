import type { DocumentContent, UnderleafDocument } from "./schema"
import { samePersistedDocument as comparePersistedDocuments } from "./persistence-semantics"

/** Plate's live children are the canonical V2 persisted content. */
export function toDocumentContent(children: unknown): DocumentContent {
  return children as DocumentContent
}

/**
 * Compare only fields persisted in a draft object. Capture timestamps are
 * local metadata and must not turn an equivalent duplicate create into a
 * conflict.
 */
export function samePersistedDocument(a: UnderleafDocument, b: UnderleafDocument): boolean {
  return comparePersistedDocuments(a, b)
}
