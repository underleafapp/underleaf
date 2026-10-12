import { captureActiveDocument } from "./document-switch-lifecycle"
import { documentConflictCommands, createDocumentConflict, resolveDraftConflict } from "./repository"
import { useDocumentStore } from "./store"

export interface UnavailableDocumentCopyResult {
  draftId: string
  capturedRevision: number
  canNavigate: boolean
}

export interface LeaveUnavailableDocumentOptions {
  documentId: string
  discardPendingChanges(): void
  navigateHome(): void | Promise<unknown>
}

/** Save the live Plate snapshot as a new V2 document while its original is unavailable. */
export async function saveUnavailableDocumentCopy(documentId: string): Promise<UnavailableDocumentCopyResult> {
  const before = useDocumentStore.getState()
  if (before.id !== documentId) throw new Error("The open document changed before recovery started.")
  if (before.remoteAvailability === "available") throw new Error("This document is available again. Save it before making a copy.")

  const local = captureActiveDocument(documentId)
  const captured = useDocumentStore.getState()
  if (captured.id !== documentId || captured.globalRevision !== before.globalRevision) {
    throw new Error("The open document changed before recovery started. Please try again.")
  }
  if (!local || local.id !== documentId) throw new Error("The live document content is not available for recovery.")

  const capturedRevision = captured.globalRevision
  const conflict = createDocumentConflict({
    local,
    filePath: captured.filePath,
    localRevision: capturedRevision,
    expectedVersion: captured.cloudVersion,
    source: "dialog",
    message: "The original document is unavailable. Save this live version as a new document.",
  })
  const result = await resolveDraftConflict(conflict, documentConflictCommands.fork())
  if (result.type !== "forked") throw new Error("The local copy could not be saved.")

  const after = useDocumentStore.getState()
  const canNavigate = after.id === documentId
    && after.globalRevision === capturedRevision
    && after.remoteAvailability !== "available"
  if (canNavigate) {
    after.markSaved(capturedRevision)
    after.setDocumentConflict(null)
  }

  return {
    draftId: result.filePath ?? result.document.id,
    capturedRevision,
    canNavigate,
  }
}

/** Explicitly discard the current dirty revision before leaving its unavailable document. */
export async function discardUnavailableDocumentAndNavigate({
  documentId,
  discardPendingChanges,
  navigateHome,
}: LeaveUnavailableDocumentOptions): Promise<void> {
  const before = useDocumentStore.getState()
  if (before.id !== documentId) throw new Error("The open document changed. Please try again.")
  const revision = before.globalRevision
  if (revision !== before.savedRevision) {
    discardPendingChanges()
    await Promise.resolve()
    const after = useDocumentStore.getState()
    if (after.id !== documentId || after.globalRevision !== revision || after.savedRevision < revision) {
      throw new Error("The document changed while leaving. Please review the current content and try again.")
    }
  }
  await navigateHome()
}
