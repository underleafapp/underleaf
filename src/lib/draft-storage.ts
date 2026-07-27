import type { Block, BlockType, VariableDefinition } from "@/types/block"
import type { PdfOptions } from "@/lib/api"

const DB_NAME = "underleaf-drafts"
const DB_VERSION = 3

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

export function isDataCloneError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "DataCloneError"
}

export function isBlobStorageError(error: unknown): boolean {
  return error instanceof DOMException &&
    error.name === "UnknownError" &&
    typeof error.message === "string" &&
    error.message.includes("Blob/File")
}

export let onStorageError: ((err: unknown, context: string) => void) | null = null

export function revokeImageUrls(blocks: Block[]): void {
  for (const block of blocks) {
    if (block.type === "image") {
      const preview = (block.data as Record<string, unknown>).preview
      if (typeof preview === "string" && preview.startsWith("blob:")) {
        URL.revokeObjectURL(preview)
      }
    }
  }
}

function reportOrSuppress(err: unknown, context: string): void {
  if (onStorageError) {
    onStorageError(err, context)
  }
}

function wrapRequest<T>(req: IDBRequest<T>, _context: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = (ev) => {
      ev.preventDefault()
      const error = req.error
      const name = error?.name ?? ""
      const message = error?.message ?? ""
      if (isQuotaError(error)) {
        reject(new StorageError("Storage quota exceeded. Try clearing old documents.", error))
      } else if (isDataCloneError(error)) {
        reject(new StorageError("Image data could not be stored. Try using smaller images.", error))
      } else if (isBlobStorageError(error)) {
        reject(new StorageError("Image data could not be stored. Try using smaller images.", error))
      } else {
        reject(new StorageError(`Database error: ${message || name || "Unknown error"}`, error))
      }
    }
  })
}

function wrapTransaction(tx: IDBTransaction, _context: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => {
      const error = tx.error
      const name = error?.name ?? ""
      const message = error?.message ?? ""
      if (isQuotaError(error)) {
        reject(new StorageError("Storage quota exceeded. Try clearing old documents.", error))
      } else if (isDataCloneError(error)) {
        reject(new StorageError(`Transaction error${_context ? ` (${_context})` : ""}: Image data could not be stored. Try using smaller images.`, error))
      } else if (isBlobStorageError(error)) {
        reject(new StorageError(`Transaction error${_context ? ` (${_context})` : ""}: Image data could not be stored. Try using smaller images.`, error))
      } else if (name === "AbortError") {
        reject(new StorageError(`Transaction error${_context ? ` (${_context})` : ""}: Save was aborted. ${message || ""}`, error))
      } else {
        reject(new StorageError(`Transaction error${_context ? ` (${_context})` : ""}: ${message || name || "Unknown error"}`, error))
      }
    }
    tx.onabort = () => {
      reject(new StorageError(`Transaction error${_context ? ` (${_context})` : ""}: Transaction was aborted`, null))
    }
  })
}

export type SnapshotType =
  | "agent_before"
  | "agent_after"
  | "agent_question"
  | "manual_save"
  | "auto_save"
  | "session_restore"

export interface VersionSnapshot {
  id: string
  draftId: string
  timestamp: number
  title: string
  blockCount: number
  type: SnapshotType
  agentSessionId?: string
  agentTurnIndex?: number
  parentSnapshotId?: string
  label?: string
  data: {
    blocks: StoredBlock[]
    title: string
    selectedId: string | null
    pdfOptions: PdfOptions
    variables?: VariableDefinition[]
  }
}

export const MAX_VERSIONS_PER_DRAFT = 100

export function getMaxDrafts(plan: string = "anonymous"): number {
  if (plan === "premium") return 50
  if (plan === "free") return 10
  return 5
}

export interface DraftMeta {
  id: string
  title: string
  updatedAt: number
  blockCount: number
  version?: number
}

export interface DraftOutput {
  id: string
  title: string
  pdfOptions: PdfOptions
  blocks: Block[]
  selectedId: string | null
  updatedAt: number
  template?: string
  agentSessionId?: string
  variables?: VariableDefinition[]
  cloudVersion?: number
}

interface StoredBlock {
  id: string
  type: BlockType
  data: Record<string, unknown>
  name?: string
  disabled?: boolean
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
  agentSessionId?: string
  variables?: VariableDefinition[]
  cloudVersion?: number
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
      if (!db.objectStoreNames.contains("chat-cache")) {
        db.createObjectStore("chat-cache", { keyPath: "sessionId" })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      const error = req.error
      reject(new StorageError(`Failed to open database: ${error?.message || "Unknown error"}`, error))
    }
  })
}

function serializeBlock(block: Block, imageAccum: StoredImage[] = []): { record: StoredBlock; images: StoredImage[] } {
  if (block.type === "image") {
    const { file, preview, ...rest } = block.data as any
    const record: StoredBlock = {
      id: block.id,
      type: "image",
      data: { ...rest },
      name: block.name,
      disabled: block.disabled,
      _hasImage: !!file,
    }
    if (file) {
      imageAccum.push({ blockId: block.id, blob: file, name: file.name, type: file.type })
    }
    return { record, images: imageAccum }
  }
  return {
    record: {
      id: block.id,
      type: block.type,
      data: { ...block.data as any },
      name: block.name,
      disabled: block.disabled,
    },
    images: imageAccum,
  }
}

export function storedBlockToBlock(r: StoredBlock, imageMap?: ReadonlyMap<string, StoredImage>): Block {
  if (r.type === "image") {
    const stored = imageMap?.get(r.id)
    if (stored) {
      const file = new File([stored.blob], stored.name, { type: stored.type })
      const preview = URL.createObjectURL(file)
      return { id: r.id, type: "image", name: r.name, disabled: r.disabled, data: { ...r.data, file, preview } } as unknown as Block
    }
    return { id: r.id, type: "image", name: r.name, disabled: r.disabled, data: { ...r.data, file: null, preview: "" } } as unknown as Block
  }
  return { id: r.id, type: r.type, name: r.name, disabled: r.disabled, data: r.data } as unknown as Block
}

function deserializeBlock(r: StoredBlock, imageMap?: ReadonlyMap<string, StoredImage>): Block {
  return storedBlockToBlock(r, imageMap)
}

function collectImageBlockIds(blocks: StoredBlock[]): string[] {
  const ids: string[] = []
  for (const b of blocks) {
    if (b._hasImage) ids.push(b.id)
  }
  return ids
}

async function getImageMap(db: IDBDatabase, blockIds: string[]): Promise<Map<string, StoredImage>> {
  const map = new Map<string, StoredImage>()
  if (blockIds.length === 0) return map
  const tx = db.transaction("images", "readonly")
  const store = tx.objectStore("images")
  const results = await Promise.all(
    blockIds.map(id =>
      wrapRequest<StoredImage | undefined>(store.get(id), "getImageMap")
        .then(img => ({ id, img }))
        .catch(() => ({ id, img: undefined }))
    )
  )
  for (const { id, img } of results) {
    if (img) map.set(id, img)
  }
  return map
}

export async function saveDraft(
  id: string,
  title: string,
  pdfOptions: PdfOptions,
  blocks: Block[],
  selectedId: string | null = null,
  template?: string,
  agentSessionId?: string,
  maxDrafts?: number,
  variables?: VariableDefinition[]
): Promise<void> {
  const db = await openDB()

  const serialized: StoredBlock[] = []
  const images: StoredImage[] = []

  for (const block of blocks) {
    const { record } = serializeBlock(block, images)
    serialized.push(record)
  }

  const currentImageBlockIds = new Set(images.map(img => img.blockId))

  // Read the existing draft's image block IDs so we only clean up
  // images that belonged to this draft (not other drafts' images)
  let oldImageBlockIds: string[] = []
  {
    const readTx = db.transaction("drafts", "readonly")
    try {
      const existing = await wrapRequest<StoredDraft | undefined>(
        readTx.objectStore("drafts").get(id),
        "saveDraft:getExisting"
      )
      if (existing) {
        oldImageBlockIds = collectImageBlockIds(existing.blocks)
      }
    } catch {
      oldImageBlockIds = []
    }
  }

  const tx = db.transaction(["drafts", "images"], "readwrite")

  try {
    await wrapRequest(tx.objectStore("drafts").put({
      id,
      title,
      pdfOptions,
      blocks: serialized,
      selectedId,
      updatedAt: Date.now(),
      template,
      agentSessionId,
      variables,
    } satisfies StoredDraft), "saveDraft")

    const imgStore = tx.objectStore("images")

    for (const img of images) {
      await wrapRequest(imgStore.put(img), "saveDraft:image")
    }

    // Retain orphaned images so version history can restore them.
    // Users can opt into cleanup via the settings toggle (underleaf_cleanup_orphaned_images).
    const shouldCleanup = typeof localStorage !== "undefined" && localStorage.getItem("underleaf_cleanup_orphaned_images") === "true"
    if (shouldCleanup) {
      for (const oldId of oldImageBlockIds) {
        if (!currentImageBlockIds.has(oldId)) {
          await wrapRequest(imgStore.delete(oldId), "saveDraft:cleanup")
        }
      }
    }

    await wrapTransaction(tx, "saveDraft")
  } catch (err) {
    try { tx.abort() } catch { /* transaction already complete */ }
    throw err
  } finally {
    db.close()
    await pruneHistory(maxDrafts)
  }
}

export async function setCloudVersion(draftId: string, version: number): Promise<void> {
  const db = await openDB()
  const tx = db.transaction("drafts", "readwrite")
  const existing = await wrapRequest<StoredDraft | undefined>(
    tx.objectStore("drafts").get(draftId),
    "setCloudVersion"
  )
  if (existing) {
    existing.cloudVersion = version
    tx.objectStore("drafts").put(existing)
  }
  await wrapTransaction(tx, "setCloudVersion")
  db.close()
}

export async function loadDraft(id: string): Promise<DraftOutput | null> {
  const db = await openDB()
  const tx = db.transaction(["drafts", "images"], "readonly")
  const draft = await wrapRequest<StoredDraft | undefined>(tx.objectStore("drafts").get(id), "loadDraft")
  if (!draft) { db.close(); return null }

  const imageBlockIds = collectImageBlockIds(draft.blocks)
  const imageMap = await getImageMap(db, imageBlockIds)

  const blocks = draft.blocks.map(r => deserializeBlock(r, imageMap))

  db.close()
  return { id: draft.id, title: draft.title, pdfOptions: draft.pdfOptions, blocks, selectedId: draft.selectedId ?? null, updatedAt: draft.updatedAt, template: draft.template, agentSessionId: draft.agentSessionId, variables: draft.variables, cloudVersion: draft.cloudVersion }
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
  const all = await wrapRequest<StoredDraft[]>(store.getAll(), "loadDraftMetas").catch((err) => { reportOrSuppress(err, "loadDraftMetas"); return [] as StoredDraft[] })
  db.close()
  return all
    .map(d => ({ id: d.id, title: d.title, updatedAt: d.updatedAt, blockCount: d.blocks.length }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function renameDraft(id: string, newTitle: string): Promise<void> {
  const db = await openDB()
  const tx = db.transaction("drafts", "readwrite")
  const draft = await wrapRequest<StoredDraft | undefined>(tx.objectStore("drafts").get(id), "renameDraft")
  if (!draft) { db.close(); throw new Error("Draft not found") }
  draft.title = newTitle
  draft.updatedAt = Date.now()
  tx.objectStore("drafts").put(draft)
  await wrapTransaction(tx, "renameDraft")
  db.close()
}

export async function duplicateDraft(id: string): Promise<string> {
  const draft = await loadDraft(id)
  if (!draft) throw new Error("Draft not found")
  const newId = crypto.randomUUID()
  await saveDraft(newId, `${draft.title} (copy)`, draft.pdfOptions, draft.blocks, null, draft.template, draft.agentSessionId, undefined, draft.variables)
  return newId
}

export async function deleteDraft(id: string): Promise<void> {
  const db = await openDB()
  const draft = await wrapRequest<StoredDraft | undefined>(
    db.transaction("drafts", "readonly").objectStore("drafts").get(id),
    "deleteDraft"
  ).catch((err) => { reportOrSuppress(err, "deleteDraft:get"); return undefined })

  const tx = db.transaction(["drafts", "images"], "readwrite")
  tx.objectStore("drafts").delete(id)

  if (draft) {
    const imgStore = tx.objectStore("images")
    const allImageIds = collectImageBlockIds(draft.blocks)
    for (const id of allImageIds) {
      imgStore.delete(id)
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
  pdfOptions: PdfOptions,
  variables?: VariableDefinition[],
  options?: {
    type?: SnapshotType
    agentSessionId?: string
    agentTurnIndex?: number
    parentSnapshotId?: string
    label?: string
  },
): Promise<void> {
  const db = await openDB()

  const serializedBlocks = blocks.map(b => serializeBlock(b).record)
  const snapshot: VersionSnapshot = {
    id: crypto.randomUUID(),
    draftId,
    timestamp: Date.now(),
    title,
    blockCount: blocks.length,
    type: options?.type ?? "auto_save",
    agentSessionId: options?.agentSessionId,
    agentTurnIndex: options?.agentTurnIndex,
    parentSnapshotId: options?.parentSnapshotId,
    label: options?.label,
    data: { blocks: serializedBlocks, title, selectedId, pdfOptions, variables },
  }

  const tx = db.transaction("versions", "readwrite")
  const store = tx.objectStore("versions")

  store.put(snapshot)

  // Queue getAll and delete synchronously in the success callback
  // to avoid the transaction auto-committing before delete runs
  await new Promise<void>((resolve, reject) => {
    const req = store.getAll()
    req.onsuccess = () => {
      const all = req.result as VersionSnapshot[]
      const draftVersions = all
        .filter(v => v.draftId === draftId)
        .sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))

      for (const v of draftVersions.slice(MAX_VERSIONS_PER_DRAFT)) {
        store.delete(v.id)
      }
      resolve()
    }
    req.onerror = () => {
      const error = req.error
      if (isQuotaError(error)) {
        reject(new StorageError("Storage quota exceeded. Try clearing old documents.", error))
      } else {
        reject(new StorageError(`Database error: ${error?.message || "Unknown error"}`, error))
      }
    }
  })

  await wrapTransaction(tx, "saveVersionSnapshot")

  db.close()

  // Notify other tabs about snapshot changes
  try {
    const bc = new BroadcastChannel("underleaf-snapshots")
    bc.postMessage({ type: "snapshot-added", draftId, snapshotId: snapshot.id, timestamp: snapshot.timestamp })
    bc.close()
  } catch {
    // BroadcastChannel not available
  }
}

export async function getVersionSnapshots(draftId: string): Promise<VersionSnapshot[]> {
  const db = await openDB()
  const tx = db.transaction("versions", "readonly")
  const store = tx.objectStore("versions")
  const all = await wrapRequest<VersionSnapshot[]>(store.getAll(), "getVersionSnapshots").catch((err) => { reportOrSuppress(err, "getVersionSnapshots"); return [] as VersionSnapshot[] })
  db.close()

  return all
    .filter(v => v.draftId === draftId)
    .sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
}

export async function getGlobalVersionMetas(): Promise<{ id: string; draftId: string; timestamp: number; title: string; blockCount: number; type: string }[]> {
  const db = await openDB()
  const tx = db.transaction("versions", "readonly")
  const store = tx.objectStore("versions")
  const all = await wrapRequest<VersionSnapshot[]>(store.getAll(), "getGlobalVersionMetas").catch((err) => { reportOrSuppress(err, "getGlobalVersionMetas"); return [] as VersionSnapshot[] })
  db.close()

  return all
    .sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
    .map(v => ({ id: v.id, draftId: v.draftId, timestamp: v.timestamp, title: v.title, blockCount: v.blockCount, type: v.type }))
}

export async function getSnapshotsByAgentSession(sessionId: string): Promise<VersionSnapshot[]> {
  const db = await openDB()
  const tx = db.transaction("versions", "readonly")
  const store = tx.objectStore("versions")
  const all = await wrapRequest<VersionSnapshot[]>(store.getAll(), "getSnapshotsByAgentSession").catch((err) => { reportOrSuppress(err, "getSnapshotsByAgentSession"); return [] as VersionSnapshot[] })
  db.close()

  return all
    .filter(v => v.agentSessionId === sessionId)
    .sort((a, b) => (a.agentTurnIndex ?? 0) - (b.agentTurnIndex ?? 0) || a.timestamp - b.timestamp)
}

export async function getSnapshotChain(draftId: string): Promise<VersionSnapshot[]> {
  const db = await openDB()
  const tx = db.transaction("versions", "readonly")
  const store = tx.objectStore("versions")
  const all = await wrapRequest<VersionSnapshot[]>(store.getAll(), "getSnapshotChain").catch((err) => { reportOrSuppress(err, "getSnapshotChain"); return [] as VersionSnapshot[] })
  db.close()

  const snapshots = all
    .filter(v => v.draftId === draftId)
    .sort((a, b) => a.timestamp - b.timestamp)

  // Build linked list from parent references
  const byParent = new Map<string, VersionSnapshot>()
  const roots: VersionSnapshot[] = []
  for (const s of snapshots) {
    if (s.parentSnapshotId) {
      byParent.set(s.parentSnapshotId, s)
    } else {
      roots.push(s)
    }
  }

  // Follow primary chain from earliest root
  if (roots.length === 0) return []
  const primaryRoot = roots.reduce((a, b) => a.timestamp < b.timestamp ? a : b)
  const chain: VersionSnapshot[] = [primaryRoot]
  let current = primaryRoot
  while (byParent.has(current.id)) {
    current = byParent.get(current.id)!
    chain.push(current)
  }

  return chain
}

export async function getOrphanedAgentBeforeSnapshots(draftId: string): Promise<VersionSnapshot[]> {
  const db = await openDB()
  const tx = db.transaction("versions", "readonly")
  const store = tx.objectStore("versions")
  const all = await wrapRequest<VersionSnapshot[]>(store.getAll(), "getOrphanedAgentBeforeSnapshots").catch((err) => { reportOrSuppress(err, "getOrphanedAgentBeforeSnapshots"); return [] as VersionSnapshot[] })
  db.close()

  const beforeSnaps = all.filter(v => v.draftId === draftId && v.type === "agent_before")
  const afterSnapIds = new Set(
    all.filter(v => v.draftId === draftId && v.type === "agent_after").map(v => v.parentSnapshotId)
  )

  return beforeSnaps.filter(v => !afterSnapIds.has(v.id))
}

export async function restoreBlocksFromSnapshot(snapshot: VersionSnapshot): Promise<Block[]> {
  const db = await openDB()
  const imageBlockIds = collectImageBlockIds(snapshot.data.blocks)
  const imageMap = await getImageMap(db, imageBlockIds)
  db.close()
  return snapshot.data.blocks.map(r => storedBlockToBlock(r, imageMap))
}

export async function deleteVersionSnapshot(id: string): Promise<void> {
  const db = await openDB()
  const tx = db.transaction("versions", "readwrite")
  tx.objectStore("versions").delete(id)
  await wrapTransaction(tx, "deleteVersionSnapshot")
  db.close()
}

const CHAT_CACHE_TTL = 24 * 60 * 60 * 1000 // 24 hours

interface CachedChatData {
  sessionId: string
  entries: unknown[]
  sessionName: string
  status: string
  updatedAt: number
}

export async function cacheChatSession(
  sessionId: string,
  data: { entries: unknown[]; sessionName: string; status: string },
): Promise<void> {
  const db = await openDB()
  const tx = db.transaction("chat-cache", "readwrite")
  tx.objectStore("chat-cache").put({
    sessionId,
    ...data,
    updatedAt: Date.now(),
  } satisfies CachedChatData)
  await wrapTransaction(tx, "cacheChatSession")
  db.close()
}

export async function getCachedChatSession(sessionId: string): Promise<CachedChatData | null> {
  const db = await openDB()
  const tx = db.transaction("chat-cache", "readonly")
  const cached = await wrapRequest<CachedChatData | undefined>(
    tx.objectStore("chat-cache").get(sessionId),
    "getCachedChatSession",
  )
  db.close()
  if (!cached) return null
  if (Date.now() - cached.updatedAt > CHAT_CACHE_TTL && (typeof navigator === "undefined" || navigator.onLine)) {
    deleteCachedChatSession(sessionId).catch(() => {})
    return null
  }
  return cached
}

export async function deleteCachedChatSession(sessionId: string): Promise<void> {
  const db = await openDB()
  const tx = db.transaction("chat-cache", "readwrite")
  tx.objectStore("chat-cache").delete(sessionId)
  await wrapTransaction(tx, "deleteCachedChatSession").catch((err) => { reportOrSuppress(err, "deleteCachedChatSession") })
  db.close()
}

async function pruneHistory(maxDrafts?: number): Promise<void> {
  const limit = maxDrafts ?? 5
  const db = await openDB()

  const readTx = db.transaction("drafts", "readonly")
  const all = await wrapRequest<StoredDraft[]>(
    readTx.objectStore("drafts").getAll(), "pruneHistory"
  ).catch((err) => { reportOrSuppress(err, "pruneHistory:getAll"); return [] as StoredDraft[] })

  if (all.length <= limit) { db.close(); return }

  const sorted = all.sort((a, b) => b.updatedAt - a.updatedAt)
  const toRemove = sorted.slice(limit)

  const writeTx = db.transaction(["drafts", "images"], "readwrite")
  const draftStore = writeTx.objectStore("drafts")
  const imgStore = writeTx.objectStore("images")

  for (const d of toRemove) {
    draftStore.delete(d.id)
    const imageBlockIds = collectImageBlockIds(d.blocks)
    for (const imgId of imageBlockIds) {
      imgStore.delete(imgId)
    }
  }

  await wrapTransaction(writeTx, "pruneHistory")
  db.close()
}
