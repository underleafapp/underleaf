import { useAuthStore } from "@/lib/auth-store"
import { queryClient } from "@/lib/query-client"
import { documentRepository } from "@/editor/document/storage"
import { duplicateDraft } from "@/editor/document/repository"
import { flushDocumentBeforeSwitch } from "@/editor/document/document-switch-lifecycle"
import { useDocumentStore } from "@/editor/document/store"
import { agentRuntime } from "./runtime"
import { exportLiveDocument } from "./editor-export"
import type { ApplicationToolPort } from "./application-types"
import { arePersistedDocumentFieldsEqual } from "@/editor/document/persistence-semantics"
import { isDesktop } from "@/lib/desktop-env"
import { stabilizeCreationTimes } from "./creation-times"

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("Agent work cancelled.", "AbortError")
}

export function createApplicationToolPort(navigate: (id: string) => Promise<void>): ApplicationToolPort {
  const identity = useAuthStore.getState().effectiveUserId
  const assertActive = (signal?: AbortSignal) => {
    throwIfAborted(signal)
    if (useAuthStore.getState().effectiveUserId !== identity) throw new Error("The active account changed. Reconnect to the current session.")
  }
  const currentEditor = (signal?: AbortSignal) => {
    assertActive(signal)
    const binding = agentRuntime.getEditor()
    if (!binding) throw new Error("Open a document before using this tool.")
    return binding
  }
  return {
    async listDocuments(options, signal) {
      assertActive(signal)
      const metas = await documentRepository.listMetas(options)
      assertActive(signal)
      return metas
    },
    async createDocument(document, _operationId, signal) {
      assertActive(signal)
      document = stabilizeCreationTimes(document, identity)
      let existing = await documentRepository.load(document.id, { signal, retryNotFound: true })
      if (isDesktop() && !existing.ok) {
        // Native documents are routed by file path, while retry identity lives
        // inside their V2 envelope. Find an earlier creation before allocating
        // another path after a page restart or an uncertain write response.
        for (const meta of await documentRepository.listMetas()) {
          assertActive(signal)
          const candidate = await documentRepository.load(meta.id, { signal, observe: false })
          if (candidate.ok && candidate.document.id === document.id) { existing = candidate; break }
        }
      }
      assertActive(signal)
      if (existing.ok) {
        if (!arePersistedDocumentFieldsEqual(existing.document, document, { includeIdentity: false })) throw new Error("This creation operation already belongs to a different document. Use a new operationId.")
        return { documentId: existing.filePath ?? existing.document.id }
      }
      if (existing.reason !== "not-found") throw new Error("Could not verify whether this document already exists. Retry when storage is available.")
      const saved = await documentRepository.save(document, { mutationId: document.id, signal })
      assertActive(signal)
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      return { documentId: saved.filePath ?? document.id }
    },
    async duplicateDocument(id, signal) {
      assertActive(signal)
      const documentId = await duplicateDraft(id, { signal })
      assertActive(signal)
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      return { documentId }
    },
    async openDocument(id, signal) {
      assertActive(signal)
      const current = useDocumentStore.getState()
      let routeId = id
      if (isDesktop()) {
        if (current.id === id && current.filePath) routeId = current.filePath
        else if (!id.toLowerCase().endsWith(".underleaf")) {
          let found = false
          for (const meta of await documentRepository.listMetas()) {
            assertActive(signal)
            const candidate = await documentRepository.load(meta.id, { signal, observe: false })
            if (candidate.ok && candidate.document.id === id) { routeId = candidate.filePath ?? meta.id; found = true; break }
          }
          if (!found) throw new Error("The requested native document was not found.")
        }
      }
      if (current.id && !(await flushDocumentBeforeSwitch(current.id))) throw new Error("The current document could not be saved. Resolve its save status before switching.")
      assertActive(signal)
      await navigate(routeId)
      const deadline = Date.now() + 15_000
      while (Date.now() < deadline) {
        assertActive(signal)
        const binding = agentRuntime.getEditor()
        // Desktop route identity may be a path while the native id is a UUID.
        const state = useDocumentStore.getState()
        if (binding && (state.id === id || state.filePath === routeId)) return { success: true, documentId: id }
        if (state.errorReason) throw new Error(`The document could not be opened: ${state.errorReason}`)
        await new Promise<void>((resolve) => setTimeout(resolve, 50))
      }
      throw new Error("The requested document did not finish loading. Check the page before retrying.")
    },
    readCurrent() { return currentEditor().port.read() },
    async saveCurrent(request, signal) {
      const binding = currentEditor(signal)
      const before = binding.port.read()
      if (before.documentId !== request.documentId || before.revision !== request.expectedRevision) throw new Error("The document changed. Read its current revision and try again.")
      const result = await binding.port.save(signal ?? new AbortController().signal)
      assertActive(signal)
      if (!binding.isCurrent()) throw new Error("This document is no longer open.")
      const after = binding.port.read()
      return { success: result.success && after.documentId === before.documentId && after.revision === before.revision, documentId: after.documentId, revision: after.revision }
    },
    async exportCurrent(request, signal) {
      const binding = currentEditor(signal)
      const result = await exportLiveDocument(binding, { ...request, download: request.download ?? false }, signal)
      assertActive(signal)
      return result
    },
  }
}
