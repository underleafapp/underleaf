import { getApiUrl } from "@/lib/api-url"
import { useAuthStore } from "@/lib/auth-store"
import { loadDocumentV2, saveDocumentV2 } from "./storage"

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
  isPinned?: boolean
  isTrashed?: boolean
  deletedAt?: number
}

export function apiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": useAuthStore.getState().effectiveUserId,
  }
}

export async function loadDraftMetas(): Promise<DraftMeta[]> {
  const response = await fetch(getApiUrl("/api/drafts"), { headers: apiHeaders(), credentials: "same-origin" })
  if (!response.ok) return []
  const data = await response.json() as { drafts?: DraftMeta[] }
  return (data.drafts ?? []).sort((a, b) => b.updatedAt - a.updatedAt)
}

async function loadForMutation(id: string) {
  const result = await loadDocumentV2(id)
  if (result.ok) return result
  if (result.reason === "not-found") throw new DocumentRepositoryError("Document not found")
  if (result.reason === "legacy-format") throw new DocumentRepositoryError("Unsupported legacy format")
  throw new DocumentRepositoryError("Failed to load document")
}

function cloneWithFreshIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneWithFreshIds)
  if (!value || typeof value !== "object") return value
  const record = value as Record<string, unknown>
  return Object.fromEntries(Object.entries(record).map(([key, child]) => [key, key === "id" && typeof child === "string" ? crypto.randomUUID() : cloneWithFreshIds(child)]))
}

export async function renameDraft(id: string, title: string): Promise<void> {
  const current = await loadForMutation(id)
  try {
    await saveDocumentV2({ ...current.document, title: title.slice(0, 500), updatedAt: new Date().toISOString() }, { clientVersion: current.cloudVersion })
  } catch (error) {
    throw new DocumentRepositoryError("Failed to rename document", error)
  }
}

export async function duplicateDraft(id: string): Promise<string> {
  const current = await loadForMutation(id)
  const newId = crypto.randomUUID()
  const now = new Date().toISOString()
  await saveDocumentV2({
    ...current.document,
    id: newId,
    title: `${current.document.title} (copy)`.slice(0, 500),
    content: cloneWithFreshIds(current.document.content) as typeof current.document.content,
    createdAt: now,
    updatedAt: now,
  })
  return newId
}

export async function deleteDraft(id: string): Promise<void> {
  return deleteDrafts([id])
}

export async function deleteDrafts(ids: string[]): Promise<void> {
  const response = await fetch(getApiUrl("/api/drafts"), {
    method: "DELETE",
    headers: apiHeaders(),
    credentials: "same-origin",
    body: JSON.stringify({ ids }),
  })
  if (!response.ok) throw new DocumentRepositoryError(`Failed to delete document(s) (${response.status})`)
}
