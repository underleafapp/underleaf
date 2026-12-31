import type { Value } from "platejs"

import { collectDocumentNodeIds, ensureDocumentNodeIds, type DocumentNodeIdFactory } from "./node-identity"
import { CONTENT_SCHEMA } from "@underleaf/document-core/schema"

export interface DocumentCommandEditorPort {
  readonly children: unknown
  readonly tf: {
    insertNodes: (nodes: Value, options?: { at?: number[]; select?: boolean }) => void
  }
}

export interface InsertDocumentNodesOptions {
  createId?: DocumentNodeIdFactory
  beforeId?: string
  afterId?: string
  select?: boolean
}

/**
 * Gives the new nodes their IDs, checks the resulting document against V2, then
 * inserts them through Plate's own transform, which keeps its undo and
 * normalization. Returns false when the editor's value is not V2 to begin with.
 */
export function insertDocumentNodes(
  editor: DocumentCommandEditorPort,
  nodes: unknown[],
  { beforeId, afterId, select, createId }: InsertDocumentNodesOptions = {},
): boolean {
  const parsed = CONTENT_SCHEMA.safeParse(editor.children)
  if (!parsed.success || nodes.length === 0) return false
  if (beforeId && afterId) throw new Error("Provide beforeId or afterId, not both")

  const content = parsed.data
  const inserted = CONTENT_SCHEMA.parse(ensureDocumentNodeIds(nodes, {
    reservedIds: collectDocumentNodeIds(content),
    ...(createId ? { createId } : {}),
  }))
  const targetId = beforeId ?? afterId
  const target = content.findIndex((node) => node.id === targetId)
  if (targetId && target < 0) throw new Error("Insertion target node was not found")
  const index = targetId ? target + (beforeId ? 0 : 1) : content.length

  editor.tf.insertNodes(inserted as Value, { at: [index], ...(select !== undefined ? { select } : {}) })
  return true
}
