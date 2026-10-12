import type { Value } from "platejs"
import type { PlateEditor } from "platejs/react"

import { applyAgentSnapshot } from "@/editor/document/apply-agent-snapshot"
import { toDocumentContent } from "@/editor/document/document-persistence-utils"
import { stripEditorGeneratedTrailingParagraph } from "@/editor/document/migration"
import { arePersistedDocumentFieldsEqual } from "@/editor/document/persistence-semantics"
import { isDocumentEditingLocked, useDocumentStore } from "@/editor/document/store"
import { computeDocumentDigest } from "@/lib/document-digest"
import { CompileError } from "@/lib/compile-errors"
import type { DocumentContent } from "@/editor/document/schema"
import type { DocumentToolPort, ToolDocumentSnapshot } from "./types"
import { snapshotKey } from "./service-utils"

export interface EditorDocumentToolPortOptions {
  editor: PlateEditor
  documentId: string
  saveBarrier: () => Promise<{ success: boolean; version: number }>
  canEdit: () => boolean
}

function assertCurrentDocument(documentId: string) {
  const state = useDocumentStore.getState()
  if (!state.isLoaded || state.errorReason || state.id !== documentId) {
    throw new Error("This document is no longer the active editor page.")
  }
  return state
}

function revisionToken(documentId: string, revision: number, snapshot: ToolDocumentSnapshot): string {
  return `${documentId}:${revision}:${computeDocumentDigest(snapshot)}`
}

function isEmptyTrailingParagraph(node: unknown): node is { id: string; type: "p"; children: [{ text: "" }] } {
  if (!node || typeof node !== "object") return false
  const candidate = node as { id?: unknown; type?: unknown; children?: unknown }
  if (typeof candidate.id !== "string" || candidate.type !== "p" || !Array.isArray(candidate.children) || candidate.children.length !== 1) return false
  const child = candidate.children[0]
  return Boolean(child && typeof child === "object" && (child as { text?: unknown }).text === "")
}

function mutationAllowed(documentId: string, canEdit: () => boolean): boolean {
  const state = useDocumentStore.getState()
  return state.isLoaded
    && !state.errorReason
    && state.id === documentId
    && state.saveStatus !== "conflict"
    && state.documentConflict === null
    && !state.isApplyingRemote
    && !isDocumentEditingLocked(state)
    && canEdit()
}

function diagnosticsFrom(error: unknown): string[] {
  if (error instanceof CompileError && error.diagnostics.length > 0) {
    return error.diagnostics.map((diagnostic) => diagnostic.message)
  }
  return [error instanceof Error ? error.message : "Compilation failed."]
}

/** Adapt a live Plate editor and its normal save path to the guarded tool core. */
export function createEditorDocumentToolPort({ editor, documentId, saveBarrier, canEdit }: EditorDocumentToolPortOptions): DocumentToolPort {
  let expectedAfterApply: ToolDocumentSnapshot | null = null
  let generatedTrailingParagraphId: string | null = null
  let revision = 0
  let observedSnapshotKey: string | null = null
  let observedHistoryBatch: unknown
  let appliedHistoryBatch: unknown

  const currentHistoryBatch = () => editor.history?.undos?.at(-1)
  const currentRevision = (snapshot: ToolDocumentSnapshot) => {
    const key = snapshotKey(snapshot)
    const historyBatch = currentHistoryBatch()
    // Plate's deferred onValueChange can bump the autosave counter after an
    // already-applied batch. Only native changes or a new history batch advance
    // the tool revision, so that bookkeeping cannot invalidate safe undo.
    if (observedSnapshotKey !== null && (key !== observedSnapshotKey || historyBatch !== observedHistoryBatch)) revision += 1
    observedSnapshotKey = key
    observedHistoryBatch = historyBatch
    return revisionToken(documentId, revision, snapshot)
  }

  const readCurrent = () => {
    const state = assertCurrentDocument(documentId)
    let content = toDocumentContent(editor.children)
    const last = content[content.length - 1]
    if (generatedTrailingParagraphId && isEmptyTrailingParagraph(last) && last.id === generatedTrailingParagraphId && expectedAfterApply) {
      const withoutGeneratedParagraph = stripEditorGeneratedTrailingParagraph(content, expectedAfterApply.content) as DocumentContent
      const candidate = {
        content: withoutGeneratedParagraph,
        title: state.title,
        publishing: state.publishing,
        variables: state.variables,
      }
      if (arePersistedDocumentFieldsEqual(candidate, expectedAfterApply, { includeIdentity: false })) {
        content = withoutGeneratedParagraph
      } else {
        // Once anything else changes, treat the trailing paragraph as part of
        // the live user document and never normalize it away.
        generatedTrailingParagraphId = null
        expectedAfterApply = null
      }
    } else if (generatedTrailingParagraphId && (!isEmptyTrailingParagraph(last) || last.id !== generatedTrailingParagraphId)) {
      generatedTrailingParagraphId = null
      expectedAfterApply = null
    }
    const snapshot: ToolDocumentSnapshot = {
      content,
      title: state.title,
      publishing: state.publishing,
      variables: state.variables,
    }
    return {
      state,
      snapshot,
    }
  }

  return {
    read() {
      const { snapshot } = readCurrent()
      return {
        documentId,
        revision: currentRevision(snapshot),
        snapshot,
        writable: mutationAllowed(documentId, canEdit),
      }
    },

    apply(snapshot) {
      if (!mutationAllowed(documentId, canEdit)) {
        throw new Error("Resolve the editor lock or save conflict before applying changes.")
      }
      assertCurrentDocument(documentId)
      expectedAfterApply = snapshot
      generatedTrailingParagraphId = null
      applyAgentSnapshot(editor, snapshot)
      appliedHistoryBatch = currentHistoryBatch()
      const normalizedContent = toDocumentContent(editor.children)
      const last = normalizedContent[normalizedContent.length - 1]
      const expectedIds = new Set(snapshot.content.map((node) => node.id))
      if (isEmptyTrailingParagraph(last) && !expectedIds.has(last.id)) {
        generatedTrailingParagraphId = last.id
      }
    },

    async save(signal) {
      if (signal.aborted || !mutationAllowed(documentId, canEdit)) return { success: false }
      const result = await saveBarrier()
      if (useDocumentStore.getState().id !== documentId) return { success: false }
      return { success: result.success }
    },

    async compile(snapshot, signal) {
      assertCurrentDocument(documentId)
      if (signal.aborted) throw new DOMException("Compilation cancelled.", "AbortError")
      try {
        const { compilePlateToPdf } = await import("@/editor/export/typst/compile")
        const result = await compilePlateToPdf(snapshot.content as Value, {
          title: snapshot.title,
          publishing: snapshot.publishing,
          variables: snapshot.variables,
        }, signal)
        if (signal.aborted) throw new DOMException("Compilation cancelled.", "AbortError")
        const live = readCurrent()
        if (!arePersistedDocumentFieldsEqual(live.snapshot, snapshot, { includeIdentity: false })) {
          return { success: false, diagnostics: ["The document changed while it was compiling. Compile the current revision again."] }
        }
        return { success: true, diagnostics: result.diagnostics.map((diagnostic) => diagnostic.message) }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") throw error
        return { success: false, diagnostics: diagnosticsFrom(error) }
      }
    },

    undo(expectedAppliedRevision) {
      if (!mutationAllowed(documentId, canEdit)) return false
      const current = readCurrent()
      if (currentRevision(current.snapshot) !== expectedAppliedRevision || !appliedHistoryBatch || currentHistoryBatch() !== appliedHistoryBatch) return false
      editor.undo()
      appliedHistoryBatch = undefined
      expectedAfterApply = null
      generatedTrailingParagraphId = null
      return true
    },
  }
}
