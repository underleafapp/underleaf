import type { PlateEditor } from "platejs/react"
import { detachDocumentData } from "@underleaf/contracts/document-integrity"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA } from "./schema"
import { applyAgentSnapshot } from "./apply-agent-snapshot"
import { stripTransientEditorNodes, toDocumentContent } from "./document-persistence-utils"
import { isDocumentEditingLocked, useDocumentStore } from "./store"
import { getDocumentSnapshotKey, saveDocumentSnapshot } from "./storage"
import type { DocumentSnapshotData, DocumentVersionSnapshot } from "./snapshot-repository"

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
 * Restore a snapshot as a new, undoable edit. The current state is saved first
 * as a "Before restore" snapshot; if that fails nothing is replaced. Autosave
 * persists the restored document through the normal revision bump.
 */
export async function restoreSnapshot(editor: PlateEditor, snapshot: DocumentVersionSnapshot): Promise<void> {
  if (isDocumentEditingLocked(useDocumentStore.getState())) {
    throw new RestoreSnapshotError("locked", "The document is read-only right now.")
  }
  const target = parseSnapshotData(snapshot.data)
  if (!target) throw new RestoreSnapshotError("corrupted", "This version is corrupted and cannot be restored.")

  const state = useDocumentStore.getState()
  const key = getDocumentSnapshotKey(state.filePath, state.id || snapshot.draftId)
  const current: DocumentSnapshotData = {
    content: toDocumentContent(editor.children),
    title: state.title,
    publishing: state.publishing,
    variables: state.variables,
  }
  let backupId = ""
  try {
    backupId = key ? await saveDocumentSnapshot(key, current, { type: "manual_save", label: BEFORE_RESTORE_LABEL }) : ""
  } catch {
    backupId = ""
  }
  if (!backupId) throw new RestoreSnapshotError("backup-failed", "Could not save your current version first, so nothing was restored.")
  useDocumentStore.getState().bumpSnapshotRevision()

  if (isDocumentEditingLocked(useDocumentStore.getState())) {
    throw new RestoreSnapshotError("locked", "The document became read-only before it could be restored.")
  }
  applyAgentSnapshot(editor, target)
}
