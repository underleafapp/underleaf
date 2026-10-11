import { getDocumentRepository } from "./storage"
import type {
  DraftMeta,
  DraftMetaListOptions,
  DraftMetadataPatch,
  DocumentRepository,
} from "./document-storage-types"
import {
  cloneWithFreshIds,
  resolveDocumentConflict,
  type DocumentConflict,
  type DocumentConflictCommand,
  type DocumentConflictResolution,
} from "./document-conflict"
import { hasDocumentPersistenceOwner, flushDocumentBeforeSwitch, captureActiveDocument } from "./document-switch-lifecycle"
import { embedOwnedDocumentAssets } from "@/lib/durable-document-assets"

export type { DraftMeta, DraftMetaListOptions, DraftMetadataPatch, DocumentRepository } from "./document-storage-types"
export { DRAFT_META_SCHEMA, deriveDraftPreviewText, draftMetaFromDocument, mapDraftMeta } from "./draft-meta"
export { CloudDocumentRepository } from "./cloud-document-repository"
export { ElectronFileDocumentRepository } from "./electron-file-document-repository"
export { getDocumentRepository } from "./storage"
export {
  createDocumentConflict,
  documentConflictCommands,
  DocumentConflictResolutionError,
  type DocumentConflict,
  type DocumentConflictCommand,
  type DocumentConflictResolution,
} from "./document-conflict"

export class DocumentRepositoryError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message)
    this.name = "DocumentRepositoryError"
  }
}

export async function loadDraftMetas(options: DraftMetaListOptions = {}): Promise<DraftMeta[]> {
  return getDocumentRepository().listMetas(options)
}

/** Update sidebar metadata without sending a full document payload. */
export async function updateDraftMetadata(patch: DraftMetadataPatch): Promise<void> {
  return getDocumentRepository().updateMetadata(patch)
}

async function loadForMutation(repository: DocumentRepository, id: string, signal?: AbortSignal) {
  const result = signal ? await repository.load(id, { signal }) : await repository.load(id)
  if (result.ok) return result
  if (result.reason === "not-found") throw new DocumentRepositoryError("Document not found")
  if (result.reason === "legacy-format") throw new DocumentRepositoryError("Unsupported legacy format")
  throw new DocumentRepositoryError("Failed to load document")
}

export { cloneWithFreshIds }

/** Resolve a conflict through the selected repository's compare-and-swap boundary. */
export async function resolveDraftConflict(
  conflict: DocumentConflict,
  command: DocumentConflictCommand,
): Promise<DocumentConflictResolution> {
  return resolveDocumentConflict(getDocumentRepository(), conflict, command)
}

export async function renameDraft(id: string, title: string): Promise<void> {
  const cleanTitle = title.slice(0, 500)
  const activeStore = (await import("./store")).useDocumentStore
  const activeState = activeStore.getState()
  // Desktop documents retain their immutable document id inside the file,
  // while sidebar/navigation ids are the native file path. Treat either as
  // the active document so a rename is persisted by the live autosave with
  // its known filePath rather than creating a second file from the UUID.
  if ((activeState.id === id || activeState.filePath === id) && hasDocumentPersistenceOwner(activeState.id)) {
    activeState.setTitle(cleanTitle)
    // The live Plate value belongs to useDocumentAutosave. A repository
    // mutation only has a separately loaded copy, so the normal full-document
    // save remains responsible for persisting the current content and version.
    return
  }

  const repository = getDocumentRepository()
  const current = await loadForMutation(repository, id)
  try {
    await repository.save({
      ...current.document,
      title: cleanTitle,
      updatedAt: new Date().toISOString(),
    }, {
      clientVersion: current.cloudVersion,
      ...(current.filePath ? { filePath: current.filePath } : {}),
    })
  } catch (error) {
    throw new DocumentRepositoryError("Failed to rename document", error)
  }
}

export async function duplicateDraft(id: string, options: { signal?: AbortSignal } = {}): Promise<string> {
  const assertActive = () => { if (options.signal?.aborted) throw new DOMException("Document duplication cancelled.", "AbortError") }
  assertActive()
  const active = (await import("./store")).useDocumentStore.getState()
  if ((active.id === id || active.filePath === id) && hasDocumentPersistenceOwner(active.id)
    && !(await flushDocumentBeforeSwitch(active.id))) throw new DocumentRepositoryError("Save this document before duplicating it")
  const repository = getDocumentRepository()
  assertActive()
  // Capture the acknowledged live owner directly; a replica read immediately
  // after its save can still return the preceding version.
  const captured = (active.id === id || active.filePath === id) ? captureActiveDocument(active.id) : null
  const current = captured ? { document: captured } : await loadForMutation(repository, id, options.signal)
  assertActive()
  const newId = crypto.randomUUID()
  const now = new Date().toISOString()
  const duplicate = {
    ...current.document,
    id: newId,
    title: `${current.document.title} (copy)`.slice(0, 500),
    content: await embedOwnedDocumentAssets(cloneWithFreshIds(current.document.content)) as typeof current.document.content,
    createdAt: now,
    updatedAt: now,
  }
  assertActive()
  const saved = options.signal ? await repository.save(duplicate, { signal: options.signal }) : await repository.save(duplicate)
  return saved.filePath ?? newId
}

export async function deleteDraft(id: string): Promise<void> {
  return deleteDrafts([id])
}

export async function deleteDrafts(ids: string[]): Promise<void> {
  return getDocumentRepository().deleteMany(ids)
}
