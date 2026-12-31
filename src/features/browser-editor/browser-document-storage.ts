import { newDocumentPublishing } from "@underleaf/document-core/theme"
import { CURRENT_DOCUMENT_SCHEMA_REVISION, CURRENT_DOCUMENT_VERSION, UNDERLEAF_DOCUMENT_SCHEMA, createEmptyContent, toIsoTimestamp, type UnderleafDocument } from "@underleaf/document-core/schema"

/**
 * The one document someone writes on the website, without the app. It is
 * kept in this browser's IndexedDB (images are stored inline), never sent
 * anywhere. The app keeps documents as files instead.
 */
const DB_NAME = "underleaf-browser"
const STORE = "documents"
const KEY = "draft"
const STAMP_KEY = "draft-stamp"

let cachedDb: Promise<IDBDatabase> | undefined

function openDatabase(): Promise<IDBDatabase> {
  if (cachedDb) return cachedDb
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("This browser cannot store documents"))
      return
    }
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); if (cachedDb === pending) cachedDb = undefined }
      db.onclose = () => { if (cachedDb === pending) cachedDb = undefined }
      resolve(db)
    }
    request.onerror = () => reject(request.error ?? new Error("Could not open browser storage"))
  })
  pending.catch(() => { if (cachedDb === pending) cachedDb = undefined })
  cachedDb = pending
  return pending
}

function isInvalidStateError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "InvalidStateError"
}

async function runTransaction<T>(
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => () => T,
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const db = await openDatabase()
    try {
      return await new Promise<T>((resolve, reject) => {
        let transaction: IDBTransaction
        try {
          transaction = db.transaction(STORE, mode)
        } catch (error) {
          reject(error)
          return
        }
        const readResult = executor(transaction.objectStore(STORE))
        transaction.oncomplete = () => resolve(readResult())
        transaction.onerror = () => reject(transaction.error ?? new Error("Browser storage failed"))
        transaction.onabort = () => reject(transaction.error ?? new Error("Browser storage failed"))
      })
    } catch (error) {
      if (attempt === 0 && isInvalidStateError(error)) {
        cachedDb = undefined
        continue
      }
      throw error
    }
  }
  throw new Error("Browser storage failed")
}

async function withStore(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest[]): Promise<unknown[]> {
  return runTransaction(mode, (store) => {
    const requests = run(store)
    return () => requests.map((request) => request.result)
  })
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
    publishing: newDocumentPublishing(),
    createdAt: now,
    updatedAt: now,
  }
}

/** A draft as stored, with the mark its last write left: another tab wrote since when the mark has changed. */
export interface StoredDraft { document: UnderleafDocument; stamp: string | undefined }

/** The saved draft, or a new empty one when there is none or it no longer reads. */
export async function loadBrowserDocument(): Promise<StoredDraft> {
  const [stored, stamp] = await withStore("readonly", (store) => [store.get(KEY), store.get(STAMP_KEY)])
  if (stored === undefined) return { document: createBrowserDocument(), stamp: undefined }
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(stored)
  if (parsed.success) return { document: parsed.data, stamp: stamp as string | undefined }
  // Keep the unreadable copy aside rather than writing over it.
  await withStore("readwrite", (store) => [store.put(stored, `${KEY}-unreadable-${Date.now()}`)])
  return { document: createBrowserDocument(), stamp: stamp as string | undefined }
}

/** The mark of the last write, without reading the draft. */
export async function browserDocumentStamp(): Promise<string | undefined> {
  const [stamp] = await withStore("readonly", (store) => [store.get(STAMP_KEY)])
  return stamp as string | undefined
}

/**
 * Writes the draft if no other tab has written since `stamp`, and returns the new mark; otherwise writes nothing and
 * returns null. The check and the write are one transaction, so two tabs cannot both pass it.
 */
export async function saveBrowserDocument(document: UnderleafDocument, stamp: string | undefined): Promise<string | null> {
  return runTransaction("readwrite", (store) => {
    const next = crypto.randomUUID()
    let written = false
    const current = store.get(STAMP_KEY)
    current.onsuccess = () => {
      if (current.result !== stamp) return
      store.put(document, KEY)
      store.put(next, STAMP_KEY)
      written = true
    }
    return () => (written ? next : null)
  })
}
