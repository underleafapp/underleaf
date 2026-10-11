import { applyNativeDocumentOperations } from "@underleaf/document-core/operations"
import {
  cloneJson,
  DocumentToolError,
  snapshotKey,
  summarizeChanges,
} from "./service-utils"
import { failureResult, serviceError, successResult, withAbort } from "./service-runtime"
import type {
  ActiveToolCall,
  BatchEnvelope,
} from "./service-runtime"
import type {
  DocumentToolPort,
  DocumentToolRead,
  DocumentToolServiceOptions,
  ToolServiceResult,
  ToolDocumentSnapshot,
} from "./types"

export interface AppliedBatch {
  operationId: string
  documentId: string
  revision: string
  before: ToolDocumentSnapshot
  after: ToolDocumentSnapshot
}

export interface MutationContext {
  port: DocumentToolPort
  config: Required<DocumentToolServiceOptions>
  readCurrent(): DocumentToolRead
  getMutationInFlight(): boolean
  setMutationInFlight(value: boolean): void
  getLastApplied(): AppliedBatch | null
  setLastApplied(value: AppliedBatch | null): void
}

export async function applyDocumentBatch(
  envelope: BatchEnvelope,
  active: ActiveToolCall,
  context: MutationContext,
): Promise<ToolServiceResult> {
  const toolName = "applyDocumentChanges" as const
  if (context.getMutationInFlight()) return failureResult(toolName, "BUSY", "Another document mutation is already running")
  context.setMutationInFlight(true)
  const { readCurrent, port, config } = context
  try {
    if (active.controller.signal.aborted) throw new DocumentToolError("CANCELLED", "Operation was cancelled before apply")
    const before = readCurrent()
    if (before.documentId !== envelope.documentId) return failureResult(toolName, "WRONG_DOCUMENT", "documentId does not match the open document")
    if (before.revision !== envelope.expectedRevision) return failureResult(toolName, "STALE_REVISION", "The document changed; read the current revision and retry with a new operationId")
    if (!before.writable) return failureResult(toolName, "DOCUMENT_LOCKED", "The document is locked while an agent turn or conflict recovery is active")

    const staged = applyNativeDocumentOperations(before.snapshot, envelope.operations)
    if (!staged.success) {
      return failureResult(toolName, "INVALID_BATCH", staged.error, { changes: summarizeChanges(before.snapshot, before.snapshot) })
    }
    if (snapshotKey(staged.state) === snapshotKey(before.snapshot)) {
      const boundary = readCurrent()
      if (boundary.documentId !== before.documentId || boundary.revision !== before.revision || snapshotKey(boundary.snapshot) !== snapshotKey(before.snapshot)) {
        return failureResult(toolName, "STALE_REVISION", "The document changed before the no-op save barrier")
      }
      let saveResult: { success: boolean }
      try {
        saveResult = await withAbort(
          Promise.resolve().then(() => port.save(active.controller.signal)),
          active,
          config.saveTimeoutMs,
          "SAVE_TIMEOUT",
        )
      } catch (error) {
        const detail = serviceError(error)
        return failureResult(toolName, detail.code, detail.message, { applied: false, saved: false })
      }
      const afterSave = readCurrent()
      const saved = saveResult.success
        && afterSave.documentId === before.documentId
        && snapshotKey(afterSave.snapshot) === snapshotKey(before.snapshot)
      if (!saved) return failureResult(toolName, "SAVE_FAILED", "The no-op save barrier did not confirm this exact document state", { applied: false, saved: false })
      return successResult(toolName, {
        documentId: before.documentId,
        revision: afterSave.revision,
        applied: false,
        saved: true,
        changes: summarizeChanges(before.snapshot, staged.state),
      })
    }

    const boundary = readCurrent()
    if (boundary.documentId !== before.documentId) return failureResult(toolName, "DOCUMENT_CHANGED", "The open document changed before apply")
    if (boundary.revision !== before.revision || snapshotKey(boundary.snapshot) !== snapshotKey(before.snapshot)) {
      return failureResult(toolName, "STALE_REVISION", "The document changed before apply; read the current revision and retry")
    }
    if (!boundary.writable) return failureResult(toolName, "DOCUMENT_LOCKED", "The document became locked before apply")
    if (active.controller.signal.aborted) throw new DocumentToolError("CANCELLED", "Operation was cancelled before apply")

    let applyError: unknown
    try {
      port.apply(cloneJson(staged.state))
    } catch (error) {
      applyError = error
    }

    let appliedState: DocumentToolRead
    try {
      appliedState = readCurrent()
    } catch {
      return failureResult(toolName, "APPLY_UNVERIFIED", applyError instanceof Error ? applyError.message : "The applied document could not be read back", {
        applied: true,
        saved: false,
      })
    }
    if (appliedState.documentId !== before.documentId) {
      return failureResult(toolName, "DOCUMENT_CHANGED_AFTER_APPLY", "The document changed immediately after apply; the previous document may contain the edit", {
        applied: true,
        saved: false,
      })
    }
    const appliedExactly = snapshotKey(appliedState.snapshot) === snapshotKey(staged.state)
    if (!appliedExactly) {
      const changed = snapshotKey(appliedState.snapshot) !== snapshotKey(before.snapshot)
      return failureResult(toolName, applyError ? "APPLY_FAILED" : "APPLY_VERIFY_FAILED", applyError instanceof Error ? applyError.message : "The live document did not match the staged batch", {
        applied: changed,
        saved: false,
        changes: summarizeChanges(before.snapshot, appliedState.snapshot),
      })
    }

    const applied: AppliedBatch = {
      operationId: envelope.operationId,
      documentId: before.documentId,
      revision: appliedState.revision,
      before: cloneJson(before.snapshot),
      after: cloneJson(staged.state),
    }
    context.setLastApplied(applied)

    const saveBoundary = readCurrent()
    if (
      saveBoundary.documentId !== applied.documentId ||
      saveBoundary.revision !== applied.revision ||
      snapshotKey(saveBoundary.snapshot) !== snapshotKey(applied.after)
    ) {
      return failureResult(toolName, "DOCUMENT_CHANGED_AFTER_APPLY", "The document changed after apply and before save; review the visible edits", {
        applied: true,
        saved: false,
        documentId: applied.documentId,
        appliedRevision: applied.revision,
        changes: summarizeChanges(before.snapshot, applied.after),
      })
    }
    if (!saveBoundary.writable) {
      return failureResult(toolName, "DOCUMENT_LOCKED_AFTER_APPLY", "The edit remains applied, but the document became locked before save", {
        applied: true,
        saved: false,
        documentId: applied.documentId,
        appliedRevision: applied.revision,
        changes: summarizeChanges(before.snapshot, applied.after),
      })
    }

    let saveResult: { success: boolean }
    try {
      saveResult = await withAbort(
        Promise.resolve().then(() => port.save(active.controller.signal)),
        active,
        config.saveTimeoutMs,
        "SAVE_TIMEOUT",
      )
    } catch (error) {
      const detail = serviceError(error)
      return failureResult(toolName, detail.code === "CANCELLED" ? "CANCELLED_AFTER_APPLY" : detail.code, detail.code === "CANCELLED" ? "The edit remains applied, but saving was stopped" : detail.message, {
        applied: true,
        saved: false,
        documentId: applied.documentId,
        appliedRevision: applied.revision,
        changes: summarizeChanges(before.snapshot, applied.after),
      })
    }

    let afterSave: DocumentToolRead
    try {
      afterSave = readCurrent()
    } catch {
      return failureResult(toolName, "DOCUMENT_CHANGED_DURING_SAVE", "The edit remains applied, but the document changed before save could be verified", {
        applied: true,
        saved: false,
        documentId: applied.documentId,
        appliedRevision: applied.revision,
        changes: summarizeChanges(before.snapshot, applied.after),
      })
    }
    const saved = saveResult.success
      && afterSave.documentId === applied.documentId
      && snapshotKey(afterSave.snapshot) === snapshotKey(applied.after)
    if (!saved) {
      return failureResult(toolName, "SAVE_FAILED", "The edit remains applied, but the save barrier did not confirm this exact document state", {
        applied: true,
        saved: false,
        documentId: applied.documentId,
        revision: afterSave.revision,
        appliedRevision: applied.revision,
        changes: summarizeChanges(before.snapshot, applied.after),
      })
    }
    return successResult(toolName, {
      documentId: applied.documentId,
      revision: afterSave.revision,
      applied: true,
      saved: true,
      appliedRevision: applied.revision,
      changes: summarizeChanges(before.snapshot, applied.after),
    })
  } finally {
    context.setMutationInFlight(false)
  }
}

export async function undoDocumentBatch(
  expectedRevision: string,
  active: ActiveToolCall,
  context: MutationContext,
): Promise<ToolServiceResult> {
  const toolName = "undoDocumentChanges" as const
  if (context.getMutationInFlight()) return failureResult(toolName, "BUSY", "Another document mutation is already running")
  context.setMutationInFlight(true)
  const { readCurrent, port, config } = context
  try {
    const applied = context.getLastApplied()
    if (!applied || applied.revision !== expectedRevision) return failureResult(toolName, "UNDO_UNAVAILABLE", "There is no matching live-tool batch to undo")
    const current = readCurrent()
    if (current.documentId !== applied.documentId || current.revision !== applied.revision || snapshotKey(current.snapshot) !== snapshotKey(applied.after)) {
      context.setLastApplied(null)
      return failureResult(toolName, "UNDO_STALE", "The document changed after the batch, so undo would overwrite newer edits")
    }
    if (!current.writable) return failureResult(toolName, "DOCUMENT_LOCKED", "The document is locked while an agent turn or conflict recovery is active")
    if (!port.undo) return failureResult(toolName, "UNDO_UNAVAILABLE", "The editor does not expose a guarded history undo")
    if (active.controller.signal.aborted) throw new DocumentToolError("CANCELLED", "Undo was cancelled before it started")
    const didUndo = port.undo(expectedRevision)
    if (!didUndo) return failureResult(toolName, "UNDO_STALE", "The editor history no longer matches this agent batch")
    let undone: DocumentToolRead
    try {
      undone = readCurrent()
    } catch {
      return failureResult(toolName, "UNDO_UNVERIFIED", "The undo ran, but the restored document could not be verified", {
        applied: true,
        saved: false,
        documentId: applied.documentId,
      })
    }
    if (undone.documentId !== applied.documentId || snapshotKey(undone.snapshot) !== snapshotKey(applied.before)) {
      return failureResult(toolName, "UNDO_VERIFY_FAILED", "The editor undo did not restore the exact previous document state", {
        applied: true,
        saved: false,
        documentId: applied.documentId,
        changes: summarizeChanges(applied.after, undone.snapshot),
      })
    }
    context.setLastApplied(null)
    try {
      const saveBoundary = readCurrent()
      if (saveBoundary.documentId !== applied.documentId || snapshotKey(saveBoundary.snapshot) !== snapshotKey(applied.before)) {
        return failureResult(toolName, "DOCUMENT_CHANGED_AFTER_UNDO", "The undo remains applied, but the document changed before save", { applied: true, saved: false, documentId: applied.documentId })
      }
      if (!saveBoundary.writable) return failureResult(toolName, "DOCUMENT_LOCKED_AFTER_UNDO", "The undo is applied, but the document became locked before save", { applied: true, saved: false, documentId: applied.documentId })
      const saved = await withAbort(
        Promise.resolve().then(() => port.save(active.controller.signal)),
        active,
        config.saveTimeoutMs,
        "SAVE_TIMEOUT",
      )
      const afterSave = readCurrent()
      const persisted = saved.success && afterSave.documentId === applied.documentId && snapshotKey(afterSave.snapshot) === snapshotKey(applied.before)
      if (!persisted) return failureResult(toolName, "SAVE_FAILED", "The undo is applied, but the save barrier did not confirm the restored state", { applied: true, saved: false, documentId: applied.documentId })
      return successResult(toolName, { documentId: applied.documentId, revision: afterSave.revision, applied: true, saved: true })
    } catch (error) {
      const detail = serviceError(error)
      return failureResult(toolName, detail.code === "CANCELLED" ? "CANCELLED_AFTER_APPLY" : detail.code, detail.message, { applied: true, saved: false, documentId: applied.documentId })
    }
  } finally {
    context.setMutationInFlight(false)
  }
}
