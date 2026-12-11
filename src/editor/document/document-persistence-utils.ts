import type { DocumentContent, UnderleafDocument } from "./schema"
import { samePersistedDocument as comparePersistedDocuments } from "./persistence-semantics"

const TRANSIENT_EDITOR_NODE_TYPES = new Set(["slash_input", "reference_input"])

/** True for Plate nodes that exist only while an editor interaction is open. */
export function isTransientEditorNode(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const type = (value as { type?: unknown }).type
  return typeof type === "string" && TRANSIENT_EDITOR_NODE_TYPES.has(type)
}

/**
 * Remove editor-only nodes from a live Plate tree without mutating the editor.
 * The canonical V2 schema intentionally excludes these nodes, but preview and
 * autosave can observe them between the trigger and its cancellation.
 */
export function stripTransientEditorNodes<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((child) => !isTransientEditorNode(child))
      .map((child) => stripTransientEditorNodes(child)) as T
  }
  if (!value || typeof value !== "object") return value

  const record = value as Record<string, unknown>
  if (!Array.isArray(record.children)) return value
  return { ...record, children: stripTransientEditorNodes(record.children) } as T
}

/** Plate's live children are the canonical V2 persisted content. */
export function toDocumentContent(children: unknown): DocumentContent {
  return stripTransientEditorNodes(children) as DocumentContent
}

/**
 * Compare only fields persisted in a draft object. Capture timestamps are
 * local metadata and must not turn an equivalent duplicate create into a
 * conflict.
 */
export function samePersistedDocument(a: UnderleafDocument, b: UnderleafDocument): boolean {
  return comparePersistedDocuments(a, b)
}
