import { getApiUrl } from "@/lib/api-url"
import { isDesktop } from "@/lib/desktop-env"
import {
  deleteLocalDocumentV2,
  isLocalDocumentPath,
  loadDocumentV2,
  loadLocalDocumentMetas,
  saveDocumentV2,
  saveLocalDocumentV2,
} from "./storage"

export class DocumentRepositoryError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message)
    this.name = "DocumentRepositoryError"
  }
}

export interface DraftMeta {
  id: string
  title: string
  updatedAt: number
  nodeCount: number
  version?: number
  folderId?: string | null
  /** Server-backed sidebar metadata. */
  starred?: boolean
  trashed?: boolean
  starredAt?: number | null
  trashedAt?: number | null
  /** Legacy/local aliases retained for native desktop metadata. */
  isPinned?: boolean
  isTrashed?: boolean
  deletedAt?: number
}

export interface DraftMetaListOptions {
  includeTrashed?: boolean
  trashedOnly?: boolean
}

export interface DraftMetadataPatch {
  ids: string[]
  starred?: boolean
  trashed?: boolean
}

export function apiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
  }
}

export async function loadDraftMetas(options: DraftMetaListOptions = {}): Promise<DraftMeta[]> {
  if (isDesktop()) return loadLocalDocumentMetas()

  const url = new URL(getApiUrl("/api/drafts"), typeof window !== "undefined" ? window.location.origin : undefined)
  // The API accepts both snake_case and camelCase filters; use its concise
  // public query name while keeping the client option explicit.
  if (options.includeTrashed) url.searchParams.set("includeTrash", "true")
  if (options.trashedOnly) url.searchParams.set("trash", "only")
  const response = await fetch(url.toString(), { headers: apiHeaders(), credentials: "same-origin" })
  if (!response.ok) return []
  const data = await response.json() as { drafts?: DraftMeta[] }
  return (data.drafts ?? []).sort((a, b) => b.updatedAt - a.updatedAt)
}

/** Update sidebar metadata without sending a full document payload. */
export async function updateDraftMetadata({ ids, starred, trashed }: DraftMetadataPatch): Promise<void> {
  const uniqueIds = [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0))]
  if (uniqueIds.length === 0 || (starred === undefined && trashed === undefined)) return

  if (isDesktop()) return
  const response = await fetch(getApiUrl("/api/drafts/metadata"), {
    method: "PATCH",
    headers: apiHeaders(),
    credentials: "same-origin",
    body: JSON.stringify({ ids: uniqueIds, starred, trashed }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as Record<string, unknown>
    throw new DocumentRepositoryError(
      typeof body.error === "string" ? body.error : `Failed to update document metadata (${response.status})`,
    )
  }
}

async function loadForMutation(id: string) {
  const result = await loadDocumentV2(id)
  if (result.ok) return result
  if (result.reason === "not-found") throw new DocumentRepositoryError("Document not found")
  if (result.reason === "legacy-format") throw new DocumentRepositoryError("Unsupported legacy format")
  throw new DocumentRepositoryError("Failed to load document")
}

export function cloneWithFreshIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneWithFreshIds)
  if (!value || typeof value !== "object") return value
  const record = value as Record<string, unknown>
  return Object.fromEntries(Object.entries(record).map(([key, child]) => [key, key === "id" && typeof child === "string" ? crypto.randomUUID() : cloneWithFreshIds(child)]))
}

export async function renameDraft(id: string, title: string): Promise<void> {
  const cleanTitle = title.slice(0, 500)
  const activeStore = (await import("./store")).useDocumentStore
  const activeState = activeStore.getState()
  if (activeState.id === id) {
    activeState.setTitle(cleanTitle)
    // The live Plate value belongs to useDocumentAutosave. A repository
    // mutation only has a separately loaded server copy, so writing it here
    // could overwrite text edited since that load. The title setter schedules
    // the normal full-document save with the current optimistic version.
    return
  }

  const current = await loadForMutation(id)
  try {
    const next = { ...current.document, title: cleanTitle, updatedAt: new Date().toISOString() }
    if (isLocalDocumentPath(id)) {
      await saveLocalDocumentV2(next, { filePath: id })
    } else {
      await saveDocumentV2(next, { clientVersion: current.cloudVersion })
    }
  } catch (error) {
    throw new DocumentRepositoryError("Failed to rename document", error)
  }
}

export async function duplicateDraft(id: string): Promise<string> {
  const current = await loadForMutation(id)
  const newId = crypto.randomUUID()
  const now = new Date().toISOString()
  const duplicate = {
    ...current.document,
    id: newId,
    title: `${current.document.title} (copy)`.slice(0, 500),
    content: cloneWithFreshIds(current.document.content) as typeof current.document.content,
    createdAt: now,
    updatedAt: now,
  }
  if (isLocalDocumentPath(id)) {
    const saved = await saveLocalDocumentV2(duplicate)
    return saved.filePath
  }
  await saveDocumentV2(duplicate)
  return newId
}

export async function deleteDraft(id: string): Promise<void> {
  return deleteDrafts([id])
}

export async function deleteDrafts(ids: string[]): Promise<void> {
  const localIds = ids.filter((id) => isLocalDocumentPath(id))
  const cloudIds = ids.filter((id) => !isLocalDocumentPath(id))
  for (const id of localIds) await deleteLocalDocumentV2(id)
  if (cloudIds.length === 0) return

  const response = await fetch(getApiUrl("/api/drafts"), {
    method: "DELETE",
    headers: apiHeaders(),
    credentials: "same-origin",
    body: JSON.stringify({ ids: cloudIds }),
  })
  if (!response.ok) throw new DocumentRepositoryError(`Failed to delete document(s) (${response.status})`)
}
