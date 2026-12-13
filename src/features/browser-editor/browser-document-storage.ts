import { CURRENT_DOCUMENT_SCHEMA_REVISION, CURRENT_DOCUMENT_VERSION, UNDERLEAF_DOCUMENT_SCHEMA, createEmptyContent, toIsoTimestamp, type UnderleafDocument } from "@/editor/document/schema"

/**
 * The one document someone writes on the website, without the app. It is
 * kept in this browser's IndexedDB (images are stored inline), never sent
 * anywhere. The app keeps documents as files instead.
 */
const DB_NAME = "underleaf-browser"
const STORE = "documents"
const KEY = "draft"

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("This browser cannot store documents"))
      return
    }
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error("Could not open browser storage"))
  })
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      const request = run(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onerror = () => reject(transaction.error ?? new Error("Browser storage failed"))
      transaction.onabort = () => reject(transaction.error ?? new Error("Browser storage failed"))
    })
  } finally {
    db.close()
  }
}

export function createBrowserDocument(): UnderleafDocument {
  const now = toIsoTimestamp()
  return {
    version: CURRENT_DOCUMENT_VERSION,
    schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
    id: crypto.randomUUID(),
    title: "Untitled document",
    content: createEmptyContent(crypto.randomUUID()) as UnderleafDocument["content"],
    variables: [],
    publishing: {},
    createdAt: now,
    updatedAt: now,
  }
}

/** The saved draft, or a new empty one when there is none or it no longer reads. */
export async function loadBrowserDocument(): Promise<UnderleafDocument> {
  const stored = await withStore<unknown>("readonly", (store) => store.get(KEY))
  if (stored === undefined) return createBrowserDocument()
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(stored)
  if (parsed.success) return parsed.data
  // Keep the unreadable copy aside rather than writing over it.
  await withStore("readwrite", (store) => store.put(stored, `${KEY}-unreadable-${Date.now()}`))
  return createBrowserDocument()
}

export async function saveBrowserDocument(document: UnderleafDocument): Promise<void> {
  await withStore("readwrite", (store) => store.put(document, KEY))
}
