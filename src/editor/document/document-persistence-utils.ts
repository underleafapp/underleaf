import deepEqual from "fast-deep-equal"

import type { DocumentContent, UnderleafDocument } from "./schema"

/** Plate's live children are the canonical V2 persisted content. */
export function toDocumentContent(children: unknown): DocumentContent {
  return children as DocumentContent
}

function cleanPublishing(publishing: Record<string, unknown> = {}): Record<string, unknown> {
  return Object.fromEntries(Object.entries(publishing).filter(([, value]) => value !== undefined))
}

function isSingleEmptyParagraph(content: unknown): boolean {
  if (!Array.isArray(content) || content.length !== 1) return false
  const first = content[0] as { type?: unknown; children?: unknown[] }
  return first?.type === "p"
    && Array.isArray(first.children)
    && first.children.length === 1
    && (first.children[0] as { text?: unknown })?.text === ""
}

/**
 * Compare only fields persisted in a draft object. Capture timestamps are
 * local metadata and must not turn an equivalent duplicate create into a
 * conflict.
 */
export function samePersistedDocument(a: UnderleafDocument, b: UnderleafDocument): boolean {
  if (a.id !== b.id || a.title !== b.title) return false
  if (!deepEqual(a.content, b.content) && (!isSingleEmptyParagraph(a.content) || !isSingleEmptyParagraph(b.content))) {
    return false
  }
  if (!deepEqual(
    cleanPublishing(a.publishing as Record<string, unknown>),
    cleanPublishing(b.publishing as Record<string, unknown>),
  )) return false
  return deepEqual(a.variables ?? [], b.variables ?? [])
}
