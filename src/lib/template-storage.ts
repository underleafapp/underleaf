import type { TemplateDefinition } from "@/types/template"
import { getApiUrl } from "@/lib/api-url"
import { getUserId } from "@/lib/utils"

// --- IndexedDB backend ---

type StoredTemplate = Omit<TemplateDefinition, "updatedAt"> & {
  updatedAt: number
}

const DB_NAME = "underleaf-templates"
const DB_VERSION = 2

class TemplateStorageError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message)
    this.name = "TemplateStorageError"
  }
}

function wrapRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(new TemplateStorageError(req.error?.message || "Database error", req.error))
  })
}

function wrapTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(new TemplateStorageError(tx.error?.message || "Transaction error", tx.error))
  })
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains("templates")) {
        db.createObjectStore("templates", { keyPath: "id" })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(new TemplateStorageError(req.error?.message || "Failed to open database", req.error))
  })
}

async function idbSave(template: TemplateDefinition): Promise<void> {
  const db = await openDB()
  const tx = db.transaction("templates", "readwrite")
  tx.objectStore("templates").put({
    ...template,
    category: "custom",
    updatedAt: Date.now(),
  } satisfies StoredTemplate)
  await wrapTransaction(tx)
  db.close()
}

async function idbLoad(): Promise<TemplateDefinition[]> {
  const db = await openDB()
  const tx = db.transaction("templates", "readonly")
  const all = await wrapRequest<StoredTemplate[]>(tx.objectStore("templates").getAll()).catch(() => [])
  db.close()
  return all.map(({ updatedAt: _, ...rest }) => rest)
}

async function idbDelete(id: string): Promise<void> {
  const db = await openDB()
  const tx = db.transaction("templates", "readwrite")
  tx.objectStore("templates").delete(id)
  await wrapTransaction(tx)
  db.close()
}

// --- Remote API backend ---

function apiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": getUserId(),
  }
}

async function apiSave(template: TemplateDefinition): Promise<void> {
  const res = await fetch(getApiUrl("/api/templates"), {
    method: "POST",
    headers: apiHeaders(),
    credentials: "same-origin",
    body: JSON.stringify({
      ...template,
      updatedAt: Date.now(),
    }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error((body as any).error || "Failed to save template")
  }
}

async function apiLoad(): Promise<TemplateDefinition[]> {
  const res = await fetch(getApiUrl("/api/templates"), {
    headers: apiHeaders(),
    credentials: "same-origin",
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error((body as any).error || "Failed to load templates")
  }
  const data = (await res.json()) as { templates: TemplateDefinition[] }
  return data.templates ?? []
}

async function apiDelete(id: string): Promise<void> {
  const res = await fetch(getApiUrl(`/api/templates/${id}`), {
    method: "DELETE",
    headers: apiHeaders(),
    credentials: "same-origin",
  })
  if (!res.ok && res.status !== 404) {
    const body = await res.json().catch(() => ({}))
    throw new Error((body as any).error || "Failed to delete template")
  }
}

// --- Backend switcher ---

let _useRemoteStorage = false
let _migrated = false

export function setUseRemoteStorage(useRemote: boolean): void {
  _useRemoteStorage = useRemote
}

/** Migrate local IndexedDB templates to the remote server. Runs once per session. */
export async function migrateLocalTemplates(): Promise<void> {
  if (_migrated) return
  const local = await idbLoad().catch(() => [])
  if (local.length === 0) {
    _migrated = true
    return
  }
  for (const t of local) {
    try {
      await apiSave(t)
    } catch {
      // skip individual failures
    }
  }
  _migrated = true
}

// --- Public API ---

export async function saveCustomTemplate(template: TemplateDefinition): Promise<void> {
  if (_useRemoteStorage) {
    return apiSave(template)
  }
  return idbSave(template)
}

export async function loadCustomTemplates(): Promise<TemplateDefinition[]> {
  if (_useRemoteStorage) {
    return apiLoad()
  }
  return idbLoad()
}

export async function deleteCustomTemplate(id: string): Promise<void> {
  if (_useRemoteStorage) {
    return apiDelete(id)
  }
  return idbDelete(id)
}
