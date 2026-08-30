import { getApiUrl } from "@/lib/api-url"
import { apiHeaders, DocumentRepositoryError as StorageError } from "@/editor/document/repository"
import { logger } from "@/lib/client-logger"
import type { Folder, CreateFolderInput, UpdateFolderInput } from "@/types/folder"
import type { DraftMeta } from "@/editor/document/repository"

import { useAuthStore } from "@/lib/auth-store"

const LOCAL_FOLDERS_KEY = "underleaf:local-folders"

function getUserScopedKey(baseKey: string): string {
  try {
    const uid = useAuthStore.getState().effectiveUserId
    return uid ? `${baseKey}:${uid}` : baseKey
  } catch {
    return baseKey
  }
}

function getLocalFolders(): Folder[] {
  if (typeof localStorage === "undefined") return []
  try {
    const scopedKey = getUserScopedKey(LOCAL_FOLDERS_KEY)
    const raw = localStorage.getItem(scopedKey) ?? (scopedKey !== LOCAL_FOLDERS_KEY ? localStorage.getItem(LOCAL_FOLDERS_KEY) : null)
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
  } catch (err) {
    logger.warn(`[folder-storage] loadFolders network fallback: ${err instanceof Error ? err.message : String(err)}`)
    return getLocalFolders()
  }
}

export async function loadFolder(id: string): Promise<{ folder: Folder; drafts: DraftMeta[]; subfolders: Folder[] } | null> {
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
  } catch (err) {
    logger.warn(`[folder-storage] loadFolder failed: ${err instanceof Error ? err.message : String(err)}`)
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
    if (err instanceof StorageError) throw err
    // Local offline creation fallback
    const now = Date.now()
    const folder: Folder = {
      id: crypto.randomUUID(),
      name: trimmedName,
      parentId: input.parentId ?? null,
      color: input.color ?? null,
      icon: input.icon ?? null,
      createdAt: now,
      updatedAt: now,
      docCount: 0,
    }
    const current = getLocalFolders()
    saveLocalFolders([...current, folder])
    return folder
  }
}

export async function updateFolder(id: string, input: UpdateFolderInput): Promise<Folder> {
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
    if (err instanceof StorageError) throw err
    // Local offline update fallback
    const current = getLocalFolders()
    let updatedFolder: Folder | null = null
    const updated = current.map((f) => {
      if (f.id === id) {
        updatedFolder = {
          ...f,
          name: input.name !== undefined ? input.name.trim() : f.name,
          parentId: input.parentId !== undefined ? input.parentId : f.parentId,
          color: input.color !== undefined ? input.color : f.color,
          icon: input.icon !== undefined ? input.icon : f.icon,
          updatedAt: Date.now(),
        }
        return updatedFolder
      }
      return f
    })
    saveLocalFolders(updated)
    if (!updatedFolder) throw new StorageError("Folder not found")
    return updatedFolder
  }
}

export async function deleteFolder(id: string, action: "move_to_root" | "move_to_trash" = "move_to_root"): Promise<void> {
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
    if (err instanceof StorageError) throw err
    const current = getLocalFolders()
    saveLocalFolders(current.filter((f) => f.id !== id))
  }
}

export async function moveDraftsToFolder(draftIds: string[], folderId: string | null): Promise<void> {
  if (draftIds.length === 0) return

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
    logger.warn(`[folder-storage] moveDraftsToFolder failed: ${err instanceof Error ? err.message : String(err)}`)
    if (err instanceof StorageError) throw err
    throw new StorageError("Failed to move documents to folder", err)
  }
}
