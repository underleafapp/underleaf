import type { PlateEditor } from "platejs/react"
import { detachDocumentData } from "@underleaf/contracts/document-integrity"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA } from "@underleaf/document-core/schema"
import { applyAgentSnapshot, type DocumentSnapshotData } from "./apply-agent-snapshot"
import { stripTransientEditorNodes } from "./document-persistence-utils"
import { isDocumentEditingLocked, useDocumentStore } from "./store"
import { saveCheckpoint, type DocumentVersionSnapshot } from "./version-history"

export const BEFORE_RESTORE_LABEL = "Before restore"

export type RestoreSnapshotFailure = "locked" | "corrupted" | "backup-failed"

export class RestoreSnapshotError extends Error {
  constructor(readonly reason: RestoreSnapshotFailure, message: string) {
    super(message)
    this.name = "RestoreSnapshotError"
  }
}

/** Validate untrusted snapshot data with the V2 schema; null means corrupted. */
export function parseSnapshotData(data: unknown): DocumentSnapshotData | null {
  const parsed = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(data)
  if (!parsed.success) return null
  const detached = detachDocumentData(parsed.data)
  return { ...detached, content: stripTransientEditorNodes(detached.content) }
}

/**
 * Restore a version as a new, undoable edit. The current file is recorded
 * first as a "Before restore" version; if that fails nothing is replaced. The
 * room saves the restored document like any other edit.
 */
export async function restoreSnapshot(editor: PlateEditor, snapshot: DocumentVersionSnapshot): Promise<void> {
  if (isDocumentEditingLocked(useDocumentStore.getState())) {
    throw new RestoreSnapshotError("locked", "The document is read-only right now.")
  }
  const target = parseSnapshotData(snapshot.data)
  if (!target) throw new RestoreSnapshotError("corrupted", "This version is corrupted and cannot be restored.")

  const documentId = useDocumentStore.getState().id
  if (!documentId || !await saveCheckpoint(documentId, BEFORE_RESTORE_LABEL)) {
    throw new RestoreSnapshotError("backup-failed", "Could not save your current version first, so nothing was restored.")
  }

  if (isDocumentEditingLocked(useDocumentStore.getState())) {
    throw new RestoreSnapshotError("locked", "The document became read-only before it could be restored.")
  }
  applyAgentSnapshot(editor, target)
}
