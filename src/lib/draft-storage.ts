import type { Block, BlockType } from "@/types/block"
import type { PdfOptions } from "@/lib/api"

const DB_NAME = "talex-drafts"
const DB_VERSION = 2

export class StorageError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message)
    this.name = "StorageError"
  }
}

export function isQuotaError(error: unknown): boolean {
  return error instanceof DOMException &&
    (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED")
}

function wrapRequest<T>(req: IDBRequest<T>, _context: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      const error = req.error
      if (isQuotaError(error)) {
        reject(new StorageError("Storage quota exceeded. Try clearing old drafts.", error))
      } else {
        reject(new StorageError(`Database error: ${error?.message || "Unknown error"}`, error))
      }
    }
  })
}

function wrapTransaction(tx: IDBTransaction, _context: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => {
      const error = tx.error
      if (isQuotaError(error)) {
        reject(new StorageError("Storage quota exceeded. Try clearing old drafts.", error))
      } else {
        reject(new StorageError(`Transaction error${_context ? ` (${_context})` : ""}: ${error?.message || "Unknown error"}`, error))
      }
    }
  })
}

export interface VersionSnapshot {
  id: string
  draftId: string
  timestamp: number
  title: string
  blockCount: number
  data: {
    blocks: StoredBlock[]
    title: string
    selectedId: string | null
    pdfOptions: PdfOptions
  }
}

export const MAX_VERSIONS_PER_DRAFT = 50

export const MAX_DRAFT_HISTORY = 20

export interface DraftMeta {
  id: string
  title: string
  updatedAt: number
  blockCount: number
}

export interface DraftOutput {
  id: string
  title: string
  pdfOptions: PdfOptions
  blocks: Block[]
  selectedId: string | null
  updatedAt: number
  template?: string
}

interface StoredBlock {
  id: string
  type: BlockType
  data: Record<string, unknown>
  _hasImage?: boolean
}

interface StoredDraft {
  id: string
  title: string
  pdfOptions: PdfOptions
  blocks: StoredBlock[]
  selectedId: string | null
  updatedAt: number
  template?: string
}

interface StoredImage {
  blockId: string
  blob: Blob
  name: string
  type: string
}

export function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains("drafts")) {
        db.createObjectStore("drafts", { keyPath: "id" })
      }
      if (!db.objectStoreNames.contains("images")) {
        db.createObjectStore("images", { keyPath: "blockId" })
      }
      if (!db.objectStoreNames.contains("versions")) {
        db.createObjectStore("versions", { keyPath: "id" })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      const error = req.error
      reject(new StorageError(`Failed to open database: ${error?.message || "Unknown error"}`, error))
    }
  })
}

function serializeBlock(block: Block): { record: StoredBlock; image?: StoredImage } {
  if (block.type === "image") {
    const { file, preview, ...rest } = block.data as any
    const record: StoredBlock = { id: block.id, type: "image", data: { ...rest }, _hasImage: !!file }
    if (file) {
      return {
        record,
        image: { blockId: block.id, blob: file, name: file.name, type: file.type },
      }
    }
    return { record }
  }
  return { record: { id: block.id, type: block.type, data: { ...block.data as any } } }
}

function deserializeBlock(r: StoredBlock, image?: StoredImage): Block {
  if (r.type === "image") {
    if (image) {
      const file = new File([image.blob], image.name, { type: image.type })
      const preview = URL.createObjectURL(file)
      return { id: r.id, type: "image", data: { ...r.data, file, preview } } as unknown as Block
    }
    return { id: r.id, type: "image", data: { ...r.data, file: null, preview: "" } } as unknown as Block
  }
  return { id: r.id, type: r.type, data: r.data } as unknown as Block
}

async function getImageMap(db: IDBDatabase, blockIds: string[]): Promise<Map<string, StoredImage>> {
  const map = new Map<string, StoredImage>()
  const tx = db.transaction("images", "readonly")
  const store = tx.objectStore("images")
  for (const id of blockIds) {
    try {
      const img = await wrapRequest<StoredImage | undefined>(store.get(id), "getImageMap")
      if (img) map.set(id, img)
    } catch {
      continue
    }
  }
  return map
}

export async function saveDraft(
  id: string,
  title: string,
  pdfOptions: PdfOptions,
  blocks: Block[],
  selectedId: string | null = null,
  template?: string
): Promise<void> {
  const db = await openDB()

  const serialized: StoredBlock[] = []
  const images: StoredImage[] = []

  for (const block of blocks) {
    const { record, image } = serializeBlock(block)
    serialized.push(record)
    if (image) images.push(image)
  }

  const currentImageBlockIds = new Set(blocks.filter(b => b.type === "image").map(b => b.id))

  const tx = db.transaction(["drafts", "images"], "readwrite")

  tx.objectStore("drafts").put({
    id,
    title,
    pdfOptions,
    blocks: serialized,
    selectedId,
    updatedAt: Date.now(),
    template,
  } satisfies StoredDraft)

  const imgStore = tx.objectStore("images")

  for (const img of images) {
    imgStore.put(img)
  }

  let allImageKeys: string[]
  try {
    allImageKeys = await wrapRequest<string[]>(imgStore.getAllKeys() as IDBRequest<string[]>, "getAllKeys")
  } catch {
    allImageKeys = []
  }

  for (const key of allImageKeys) {
    if (!currentImageBlockIds.has(key)) {
      imgStore.delete(key)
    }
  }

  await wrapTransaction(tx, "saveDraft")

  db.close()

  await pruneHistory()
}

export async function loadDraft(id: string): Promise<DraftOutput | null> {
  const db = await openDB()
  const tx = db.transaction(["drafts", "images"], "readonly")
  const draft = await wrapRequest<StoredDraft | undefined>(tx.objectStore("drafts").get(id), "loadDraft")
  if (!draft) { db.close(); return null }

  const imageBlockIds = draft.blocks.filter(b => b._hasImage).map(b => b.id)
  const imageMap = await getImageMap(db, imageBlockIds)

  const blocks = draft.blocks.map(r => {
    const stored = r._hasImage ? imageMap.get(r.id) : undefined
    return deserializeBlock(r, stored)
  })

  db.close()
  return { id: draft.id, title: draft.title, pdfOptions: draft.pdfOptions, blocks, selectedId: draft.selectedId ?? null, updatedAt: draft.updatedAt, template: draft.template }
}

export async function loadLatestDraft(): Promise<DraftOutput | null> {
  const metas = await loadDraftMetas()
  if (metas.length === 0) return null
  return loadDraft(metas[0].id)
}

export async function loadDraftMetas(): Promise<DraftMeta[]> {
  const db = await openDB()
  const tx = db.transaction("drafts", "readonly")
  const store = tx.objectStore("drafts")
  const all = await wrapRequest<StoredDraft[]>(store.getAll(), "loadDraftMetas").catch(() => [] as StoredDraft[])
  db.close()
  return all
    .map(d => ({ id: d.id, title: d.title, updatedAt: d.updatedAt, blockCount: d.blocks.length }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function deleteDraft(id: string): Promise<void> {
  const db = await openDB()
  const draft = await wrapRequest<StoredDraft | undefined>(
    db.transaction("drafts", "readonly").objectStore("drafts").get(id),
    "deleteDraft"
  ).catch(() => undefined)

  const tx = db.transaction(["drafts", "images"], "readwrite")
  tx.objectStore("drafts").delete(id)

  if (draft) {
    const imgStore = tx.objectStore("images")
    for (const b of draft.blocks) {
      if (b._hasImage) imgStore.delete(b.id)
    }
  }

  await wrapTransaction(tx, "deleteDraft")
  db.close()
}

export async function saveVersionSnapshot(
  draftId: string,
  title: string,
  blocks: Block[],
  selectedId: string | null,
  pdfOptions: PdfOptions
): Promise<void> {
  const db = await openDB()
  const tx = db.transaction("versions", "readwrite")
  const store = tx.objectStore("versions")

  const serializedBlocks = blocks.map(b => serializeBlock(b).record)
  const snapshot: VersionSnapshot = {
    id: crypto.randomUUID(),
    draftId,
    timestamp: Date.now(),
    title,
    blockCount: blocks.length,
    data: { blocks: serializedBlocks, title, selectedId, pdfOptions },
  }

  store.put(snapshot)

  const all = await wrapRequest<VersionSnapshot[]>(store.getAll(), "saveVersionSnapshot").catch(() => [] as VersionSnapshot[])

  const draftVersions = all.filter(v => v.draftId === draftId)
    .sort((a, b) => b.timestamp - a.timestamp)

  for (const v of draftVersions.slice(MAX_VERSIONS_PER_DRAFT)) {
    store.delete(v.id)
  }

  await wrapTransaction(tx, "saveVersionSnapshot")

  db.close()
}

export async function getVersionSnapshots(draftId: string): Promise<VersionSnapshot[]> {
  const db = await openDB()
  const tx = db.transaction("versions", "readonly")
  const store = tx.objectStore("versions")
  const all = await wrapRequest<VersionSnapshot[]>(store.getAll(), "getVersionSnapshots").catch(() => [] as VersionSnapshot[])
  db.close()

  return all
    .filter(v => v.draftId === draftId)
    .sort((a, b) => b.timestamp - a.timestamp)
}

export async function getGlobalVersionMetas(): Promise<{ id: string; draftId: string; timestamp: number; title: string; blockCount: number }[]> {
  const db = await openDB()
  const tx = db.transaction("versions", "readonly")
  const store = tx.objectStore("versions")
  const all = await wrapRequest<VersionSnapshot[]>(store.getAll(), "getGlobalVersionMetas").catch(() => [] as VersionSnapshot[])
  db.close()

  return all
    .sort((a, b) => b.timestamp - a.timestamp)
    .map(v => ({ id: v.id, draftId: v.draftId, timestamp: v.timestamp, title: v.title, blockCount: v.blockCount }))
}

async function pruneHistory(): Promise<void> {
  const db = await openDB()
  const tx = db.transaction("drafts", "readonly")
  const store = tx.objectStore("drafts")
  const all = await wrapRequest<StoredDraft[]>(store.getAll(), "pruneHistory").catch(() => [] as StoredDraft[])
  db.close()

  if (all.length <= MAX_DRAFT_HISTORY) return

  const sorted = all.sort((a, b) => b.updatedAt - a.updatedAt)
  const toRemove = sorted.slice(MAX_DRAFT_HISTORY)

  for (const d of toRemove) {
    await deleteDraft(d.id).catch(() => {})
  }
}
