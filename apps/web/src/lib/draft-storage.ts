import type { Block, BlockType } from "@/types/block"
import type { PdfOptions } from "@/lib/api"

const DB_NAME = "talex-drafts"
const DB_VERSION = 1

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
}

interface StoredImage {
  blockId: string
  blob: Blob
  name: string
  type: string
}

function openDB(): Promise<IDBDatabase> {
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

    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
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
    const img = await new Promise<StoredImage | undefined>((resolve, reject) => {
      const req = store.get(id)
      req.onsuccess = () => resolve(req.result ?? undefined)
      req.onerror = () => reject(req.error)
    })
    if (img) map.set(id, img)
  }
  return map
}

export async function saveDraft(
  id: string,
  title: string,
  pdfOptions: PdfOptions,
  blocks: Block[],
  selectedId: string | null = null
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
  } satisfies StoredDraft)

  const imgStore = tx.objectStore("images")

  for (const img of images) {
    imgStore.put(img)
  }

  const allImageKeys = await new Promise<string[]>((resolve, reject) => {
    const req = imgStore.getAllKeys()
    req.onsuccess = () => resolve(req.result as string[])
    req.onerror = () => reject(req.error)
  })

  for (const key of allImageKeys) {
    if (!currentImageBlockIds.has(key)) {
      imgStore.delete(key)
    }
  }

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })

  db.close()

  await pruneHistory()
}

export async function loadDraft(id: string): Promise<DraftOutput | null> {
  const db = await openDB()
  const tx = db.transaction(["drafts", "images"], "readonly")
  const draft = await new Promise<StoredDraft | undefined>((resolve, reject) => {
    const req = tx.objectStore("drafts").get(id)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  if (!draft) { db.close(); return null }

  const imageBlockIds = draft.blocks.filter(b => b._hasImage).map(b => b.id)
  const imageMap = await getImageMap(db, imageBlockIds)

  const blocks = draft.blocks.map(r => {
    const stored = r._hasImage ? imageMap.get(r.id) : undefined
    return deserializeBlock(r, stored)
  })

  db.close()
  return { id: draft.id, title: draft.title, pdfOptions: draft.pdfOptions, blocks, selectedId: draft.selectedId ?? null, updatedAt: draft.updatedAt }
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
  const all = await new Promise<StoredDraft[]>((resolve, reject) => {
    const req = store.getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  db.close()
  return all
    .map(d => ({ id: d.id, title: d.title, updatedAt: d.updatedAt, blockCount: d.blocks.length }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function deleteDraft(id: string): Promise<void> {
  const db = await openDB()
  const draft = await new Promise<StoredDraft | undefined>((resolve, reject) => {
    const req = db.transaction("drafts", "readonly").objectStore("drafts").get(id)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

  const tx = db.transaction(["drafts", "images"], "readwrite")
  tx.objectStore("drafts").delete(id)

  if (draft) {
    const imgStore = tx.objectStore("images")
    for (const b of draft.blocks) {
      if (b._hasImage) imgStore.delete(b.id)
    }
  }

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}

async function pruneHistory(): Promise<void> {
  const db = await openDB()
  const tx = db.transaction("drafts", "readonly")
  const store = tx.objectStore("drafts")
  const all = await new Promise<StoredDraft[]>((resolve, reject) => {
    const req = store.getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  db.close()

  if (all.length <= MAX_DRAFT_HISTORY) return

  const sorted = all.sort((a, b) => b.updatedAt - a.updatedAt)
  const toRemove = sorted.slice(MAX_DRAFT_HISTORY)

  for (const d of toRemove) {
    await deleteDraft(d.id)
  }
}
