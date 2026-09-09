import { getApiUrl } from "@/lib/api-url"
import { apiHeaders, DocumentRepositoryError as StorageError } from "@/editor/document/repository"
import type { Folder, CreateFolderInput, UpdateFolderInput } from "@/types/folder"
import type { DraftMeta } from "@/editor/document/repository"

import { useAuthStore } from "@/lib/auth-store"
import { isDesktop } from "@/lib/desktop-env"
import {
  isLocalDocumentPath,
  loadLocalDocumentMetas,
  loadLocalDocumentV2,
  saveLocalDocumentV2,
} from "@/editor/document/storage"

const LOCAL_FOLDERS_KEY = "underleaf:local-folders"

function getUserScopedKey(baseKey: string): string {
  try {
    const uid = useAuthStore.getState().effectiveUserId
    return uid ? `${baseKey}:${uid}` : baseKey
  } catch {
    return baseKey
  }
}

function mayReadLegacyLocalState(): boolean {
  try {
    // The unscoped key predates account-scoped storage. It is safe only for an
    // anonymous session; using it after sign-in exposes the previous local
    // browser user's folder names and hierarchy.
    return !useAuthStore.getState().user?.id
  } catch {
    return true
  }
}

function getLocalFolders(): Folder[] {
  if (typeof localStorage === "undefined") return []
  try {
    const scopedKey = getUserScopedKey(LOCAL_FOLDERS_KEY)
    const raw = localStorage.getItem(scopedKey)
      ?? (scopedKey !== LOCAL_FOLDERS_KEY && mayReadLegacyLocalState() ? localStorage.getItem(LOCAL_FOLDERS_KEY) : null)
    if (!raw) return []
    return JSON.parse(raw) as Folder[]
  } catch {
    return []
  }
}

function saveLocalFolders(folders: Folder[]): void {
  if (typeof localStorage === "undefined") return
  try {
    const scopedKey = getUserScopedKey(LOCAL_FOLDERS_KEY)
    localStorage.setItem(scopedKey, JSON.stringify(folders))
  } catch {
    // Quotas or private browsing
  }
}

export async function loadFolders(): Promise<Folder[]> {
  if (isDesktop()) {
    return getLocalFolders()
  }

  try {
    const res = await fetch(getApiUrl("/api/folders"), {
      headers: apiHeaders(),
      credentials: "same-origin",
    })

    if (!res.ok) {
      // If unauthorized or local anonymous mode, return local folders
      return getLocalFolders()
    }

    const data = await res.json() as { folders: Folder[] }
    const folders = data.folders ?? []
    saveLocalFolders(folders)
    return folders
  } catch {
    // Folder navigation can render from the last known local cache while the
    // authenticated API is temporarily unavailable.
    return getLocalFolders()
  }
}

export async function loadFolder(id: string): Promise<{ folder: Folder; drafts: DraftMeta[]; subfolders: Folder[] } | null> {
  if (isDesktop()) {
    const local = getLocalFolders().find((f) => f.id === id)
    if (local) {
      const subfolders = getLocalFolders().filter((f) => f.parentId === id)
      const metas = await loadLocalDocumentMetas().catch(() => [])
      const drafts = metas.filter((m) => m.folderId === id)
      return { folder: local, drafts, subfolders }
    }
    return null
  }

  try {
    const res = await fetch(getApiUrl(`/api/folders/${id}`), {
      headers: apiHeaders(),
      credentials: "same-origin",
    })

    if (res.status === 404) return null
    if (!res.ok) {
      throw new StorageError(`Failed to load folder (${res.status})`, res)
    }

    const data = await res.json() as {
      folder: Folder
      drafts: DraftMeta[]
      subfolders: Folder[]
    }
    return data
  } catch {
    const local = getLocalFolders().find((f) => f.id === id)
    if (local) {
      const subfolders = getLocalFolders().filter((f) => f.parentId === id)
      return { folder: local, drafts: [], subfolders }
    }
    return null
  }
}

export async function createFolder(input: CreateFolderInput): Promise<Folder> {
  const trimmedName = input.name.trim()
  if (!trimmedName) {
    throw new StorageError("Folder name cannot be empty")
  }

  if (isDesktop()) {
    const now = Date.now()
    const newFolder: Folder = {
      id: crypto.randomUUID(),
      name: trimmedName,
      parentId: input.parentId ?? null,
      color: input.color ?? null,
      icon: input.icon ?? null,
      createdAt: now,
      updatedAt: now,
    }
    const current = getLocalFolders()
    saveLocalFolders([...current, newFolder])
    return newFolder
  }

  try {
    const res = await fetch(getApiUrl("/api/folders"), {
      method: "POST",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify({
        name: trimmedName,
        parentId: input.parentId ?? null,
        color: input.color ?? null,
        icon: input.icon ?? null,
      }),
    })

    if (!res.ok) {
      const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
      throw new StorageError((errorBody.error as string) || `Failed to create folder (${res.status})`, res)
    }

    const data = await res.json() as { folder: Folder }
    const current = getLocalFolders()
    saveLocalFolders([...current, data.folder])
    return data.folder
  } catch (err) {
    throw err instanceof StorageError ? err : new StorageError("Could not create folder while offline", err)
  }
}

export async function updateFolder(id: string, input: UpdateFolderInput): Promise<Folder> {
  if (isDesktop()) {
    const current = getLocalFolders()
    const index = current.findIndex((f) => f.id === id)
    if (index === -1) {
      throw new StorageError("Folder not found")
    }
    const updated: Folder = {
      ...current[index],
      ...(input.name !== undefined ? { name: input.name.trim() || current[index].name } : {}),
      ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
      ...(input.color !== undefined ? { color: input.color } : {}),
      ...(input.icon !== undefined ? { icon: input.icon } : {}),
      updatedAt: Date.now(),
    }
    const next = [...current]
    next[index] = updated
    saveLocalFolders(next)
    return updated
  }

  try {
    const res = await fetch(getApiUrl(`/api/folders/${id}`), {
      method: "PUT",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify(input),
    })

    if (!res.ok) {
      const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
      throw new StorageError((errorBody.error as string) || `Failed to update folder (${res.status})`, res)
    }

    const data = await res.json() as { folder: Folder }
    const current = getLocalFolders()
    saveLocalFolders(current.map((f) => (f.id === id ? { ...f, ...data.folder } : f)))
    return data.folder
  } catch (err) {
    throw err instanceof StorageError ? err : new StorageError("Could not update folder while offline", err)
  }
}

export async function deleteFolder(id: string, action: "move_to_root" | "move_to_parent" = "move_to_root"): Promise<void> {
  if (isDesktop()) {
    const current = getLocalFolders()
    const deleted = current.find((folder) => folder.id === id)
    if (!deleted) throw new StorageError("Folder not found")
    const targetParentId = action === "move_to_parent" ? deleted.parentId : null

    // Match the cloud endpoint: deleting a folder preserves its direct
    // children and documents by reparenting both before removing it.
    const now = Date.now()
    saveLocalFolders(current
      .filter((folder) => folder.id !== id)
      .map((folder) => folder.parentId === id
        ? { ...folder, parentId: targetParentId, updatedAt: now }
        : folder))

    const metas = await loadLocalDocumentMetas().catch(() => [])
    const draftsInFolder = metas.filter((m) => m.folderId === id)
    for (const draft of draftsInFolder) {
      if (isLocalDocumentPath(draft.id)) {
        try {
          const doc = await loadLocalDocumentV2(draft.id)
          if (doc.ok && doc.document.folderId === id) {
            await saveLocalDocumentV2({
              ...doc.document,
              folderId: targetParentId,
            })
          }
        } catch {
          // Best effort matches the former desktop behavior for unavailable
          // local files; the folder topology is still repaired.
        }
      }
    }
    return
  }

  try {
    const res = await fetch(getApiUrl(`/api/folders/${id}?action=${action}`), {
      method: "DELETE",
      headers: apiHeaders(),
      credentials: "same-origin",
    })

    if (!res.ok) {
      const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
      throw new StorageError((errorBody.error as string) || `Failed to delete folder (${res.status})`, res)
    }

    const current = getLocalFolders()
    saveLocalFolders(current.filter((f) => f.id !== id))
  } catch (err) {
    throw err instanceof StorageError ? err : new StorageError("Could not delete folder while offline", err)
  }
}

export async function moveDraftsToFolder(draftIds: string[], folderId: string | null): Promise<void> {
  if (draftIds.length === 0) return

  if (isDesktop()) {
    for (const id of draftIds) {
      if (isLocalDocumentPath(id)) {
        try {
          const doc = await loadLocalDocumentV2(id)
          if (doc.ok) {
            await saveLocalDocumentV2({
              ...doc.document,
              folderId: folderId ?? null,
            })
          }
        } catch {
          // ignore or throw
        }
      }
    }
    return
  }

  try {
    const res = await fetch(getApiUrl("/api/drafts/move"), {
      method: "POST",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify({
        draftIds,
        folderId: folderId ?? null,
      }),
    })

    if (!res.ok) {
      const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
      throw new StorageError((errorBody.error as string) || `Failed to move documents (${res.status})`, res)
    }
  } catch (err) {
    if (err instanceof StorageError) throw err
    throw new StorageError("Failed to move documents to folder", err)
  }
}
