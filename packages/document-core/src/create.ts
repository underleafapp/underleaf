import { UNDERLEAF_DOCUMENT_SCHEMA, createEmptyContent, type UnderleafDocument } from "./schema"

/** Storage adapters allocate identity and time once, before committing a retryable creation. */
export function createBlankDocument(title: string, identity: { id: string; createdAt: string }): UnderleafDocument {
  return UNDERLEAF_DOCUMENT_SCHEMA.parse({
    version: 2,
    schemaRevision: 2,
    id: identity.id,
    title,
    content: createEmptyContent(`${identity.id}:paragraph`),
    publishing: {},
    variables: [],
    createdAt: identity.createdAt,
    updatedAt: identity.createdAt,
  })
}
