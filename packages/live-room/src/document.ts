import * as Y from "yjs"
import { slateNodesToInsertDelta, yTextToSlateElement } from "@slate-yjs/core"
import type { Descendant } from "slate"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"

/** Shared type names. The content root is the slate-yjs editor root. */
export const CONTENT_KEY = "content"
export const META_KEY = "meta"

export type DocumentMetadata = Pick<UnderleafDocument, "title" | "publishing" | "variables">
export type DocumentIdentity = Pick<UnderleafDocument, "id" | "createdAt">

export function contentRoot(ydoc: Y.Doc): Y.XmlText {
  return ydoc.get(CONTENT_KEY, Y.XmlText) as Y.XmlText
}

export function metadataMap(ydoc: Y.Doc): Y.Map<unknown> {
  return ydoc.getMap(META_KEY)
}

/** Seed an empty Y.Doc with a stored V2 document. */
export function writeDocument(ydoc: Y.Doc, document: UnderleafDocument, origin: unknown = null): void {
  ydoc.transact(() => {
    const root = contentRoot(ydoc)
    if (root.length > 0) root.delete(0, root.length)
    root.applyDelta(slateNodesToInsertDelta(document.content as unknown as Descendant[]))
    const meta = metadataMap(ydoc)
    meta.set("title", document.title)
    meta.set("publishing", document.publishing)
    meta.set("variables", document.variables)
  }, origin)
}

export function createDocumentYDoc(document: UnderleafDocument): Y.Doc {
  const ydoc = new Y.Doc()
  writeDocument(ydoc, document)
  return ydoc
}

export function readContent(ydoc: Y.Doc): unknown[] {
  return yTextToSlateElement(contentRoot(ydoc)).children as unknown[]
}

export function readMetadata(ydoc: Y.Doc, fallback: DocumentMetadata): DocumentMetadata {
  const meta = metadataMap(ydoc)
  return {
    title: typeof meta.get("title") === "string" ? meta.get("title") as string : fallback.title,
    publishing: (meta.get("publishing") ?? fallback.publishing) as DocumentMetadata["publishing"],
    variables: (meta.get("variables") ?? fallback.variables) as DocumentMetadata["variables"],
  }
}

/**
 * Build the unvalidated V2 candidate for the current live state. Callers
 * validate it before it may become stored content.
 */
export function readDocument(ydoc: Y.Doc, identity: DocumentIdentity, fallback: DocumentMetadata, updatedAt: string): UnderleafDocument {
  return {
    version: 2,
    schemaRevision: 2,
    id: identity.id,
    createdAt: identity.createdAt,
    updatedAt,
    ...readMetadata(ydoc, fallback),
    content: readContent(ydoc) as UnderleafDocument["content"],
  }
}

export function validateDocument(document: unknown): { ok: true; document: UnderleafDocument } | { ok: false; message: string; path: (string | number)[] } {
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(document)
  if (parsed.success) return { ok: true, document: parsed.data }
  const issue = parsed.error.issues[0]
  return { ok: false, message: issue?.message ?? "The live document failed V2 validation.", path: (issue?.path ?? []) as (string | number)[] }
}
