import type { TemplateDefinition } from "@/types/template"

type StoredTemplate = TemplateDefinition & {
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

export async function saveCustomTemplate(template: TemplateDefinition): Promise<void> {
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

export async function loadCustomTemplates(): Promise<TemplateDefinition[]> {
  const db = await openDB()
  const tx = db.transaction("templates", "readonly")
  const all = await wrapRequest<StoredTemplate[]>(tx.objectStore("templates").getAll()).catch(() => [])
  db.close()
  return all.map(({ updatedAt: _, ...rest }) => rest)
}

export async function deleteCustomTemplate(id: string): Promise<void> {
  const db = await openDB()
  const tx = db.transaction("templates", "readwrite")
  tx.objectStore("templates").delete(id)
  await wrapTransaction(tx)
  db.close()
}
