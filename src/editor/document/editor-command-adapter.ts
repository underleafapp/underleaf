import type { Value } from "platejs"

import { createDocumentCommand, DOCUMENT_ACTIONS } from "@/editor/action-registry"
import { applyDocumentCommand, type ApplyDocumentCommandOptions } from "./commands"
import { CONTENT_SCHEMA } from "./schema"

export interface DocumentCommandEditorPort {
  readonly children: unknown
  readonly tf: {
    insertNodes: (nodes: Value, options?: { at?: number[]; select?: boolean }) => void
  }
}

export interface InsertDocumentNodesOptions extends ApplyDocumentCommandOptions {
  beforeId?: string
  afterId?: string
  select?: boolean
}

/**
 * Execute an insertion through the document/action boundary, then commit only
 * the command-produced nodes through Plate's native transform. Keeping the
 * commit small preserves Plate's undo and normalization behavior while making
 * ID allocation and persistence validation shared with non-editor callers.
 */
export function insertDocumentNodes(
  editor: DocumentCommandEditorPort,
  nodes: unknown[],
  options: InsertDocumentNodesOptions = {},
): boolean {
  const parsed = CONTENT_SCHEMA.safeParse(editor.children)
  if (!parsed.success) return false

  const existingIds = new Set(parsed.data.map((node) => node.id))
  const command = createDocumentCommand(DOCUMENT_ACTIONS.insertNodes, {
    nodes,
    ...(options.beforeId ? { beforeId: options.beforeId } : {}),
    ...(options.afterId ? { afterId: options.afterId } : {}),
    ...(options.select !== undefined ? { select: options.select } : {}),
  })
  const next = applyDocumentCommand(
    { content: parsed.data, selection: null },
    command,
    options,
  )
  const inserted = next.content.filter((node) => !existingIds.has(node.id))
  if (inserted.length === 0) return false

  const insertionIndex = next.content.findIndex((node) => node.id === inserted[0]?.id)
  if (insertionIndex < 0) return false

  editor.tf.insertNodes(inserted as Value, {
    at: [insertionIndex],
    ...(options.select !== undefined ? { select: options.select } : {}),
  })
  return true
}
