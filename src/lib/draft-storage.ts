import { getApiUrl } from "@/lib/api-url"
import { useAuthStore } from "@/lib/auth-store"
import { logger } from "@/lib/client-logger"
import type { Block, VariableDefinition } from "@/types/block"
import type { PdfOptions } from "@/lib/api"
import { uploadWithRetry } from "@/lib/upload-service"
import { serializeBlocks as serializeBlocksForSave, deserializeBlock, type SerializedBlock } from "@/lib/block-serialization"
import { loadDocumentV2, saveDocumentV2 } from "@/editor/document/storage"
import type { UnderleafDocument } from "@/editor/document/schema"

export class StorageError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message)
    this.name = "StorageError"
  }
}

export let onStorageError: ((err: unknown, context: string) => void) | null = null

export type SnapshotType =
  | "manual_save"
  | "auto_save"

export interface VersionSnapshot {
  id: string
  draftId: string
  timestamp: number
  title: string
  blockCount: number
  type: SnapshotType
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
  folderId?: string | null
  isPinned?: boolean
  isTrashed?: boolean
  deletedAt?: number
}

export interface DraftOutput {
  id: string
  title: string
  pdfOptions: PdfOptions
  blocks: Block[]
  selectedId: string | null
  updatedAt: number
  folderId?: string | null
  template?: string
  agentSessionId?: string
  variables?: VariableDefinition[]
  cloudVersion?: number
}

export interface StoredBlock extends SerializedBlock {}

type MutationDocument =
  | { format: "v2"; document: UnderleafDocument; cloudVersion: number }
  | { format: "v1"; draft: DraftOutput }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

async function loadDocumentForMutation(id: string): Promise<MutationDocument | null> {
  const result = await loadDocumentV2(id, { includeLegacyPayload: true })
  if (result.ok) {
    return { format: "v2", document: result.document, cloudVersion: result.cloudVersion }
  }

  if (result.reason !== "legacy-format" || !result.legacyPayload) {
    if (result.reason === "not-found") return null
    throw new StorageError(
      result.reason === "invalid" ? "Cannot modify an invalid document" : "Failed to load draft",
    )
  }

  const payload = result.legacyPayload
  if (typeof payload.title !== "string" || !Array.isArray(payload.blocks)) {
    throw new StorageError("Cannot modify an invalid document")
  }

  const blocks = payload.blocks.map((block) => {
    if (!isRecord(block) || typeof block.id !== "string" || typeof block.type !== "string" || !isRecord(block.data)) {
      throw new StorageError("Cannot modify an invalid document")
    }
    return deserializeBlock(block as unknown as SerializedBlock)
  })

  return {
    format: "v1",
    draft: {
      id,
      title: payload.title,
      pdfOptions: (isRecord(payload.pdfOptions) ? payload.pdfOptions : {}) as unknown as PdfOptions,
      blocks,
      selectedId: typeof payload.selectedId === "string" ? payload.selectedId : null,
      updatedAt: typeof payload.updatedAt === "number" ? payload.updatedAt : Date.now(),
      folderId: typeof payload.folderId === "string" ? payload.folderId : null,
      template: typeof payload.template === "string" ? payload.template : undefined,
      agentSessionId: typeof payload.agentSessionId === "string" ? payload.agentSessionId : undefined,
      variables: Array.isArray(payload.variables) ? payload.variables as VariableDefinition[] : undefined,
    },
  }
}

export function apiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": useAuthStore.getState().effectiveUserId,
  }
}

/** Uploads are bounded: parallel main-thread compression + network requests
 * for a figure-heavy draft would starve the UI (and memory) on large imports. */
const IMAGE_UPLOAD_CONCURRENCY = 3

/** Abort timeout for the draft JSON PUT. The uploads already time out per
 * attempt; the final request previously had none and could hang forever. */
export const SAVE_DRAFT_TIMEOUT_MS = 60_000

/**
 * Returns an abort signal for the draft PUT, or undefined in environments
 * where signals are rejected — e.g. MSW's undici fetch interception in tests
 * throws on cross-realm AbortSignals. Probing with a throwaway Request keeps
 * the timeout in real browsers while staying harmless under test.
 */
function draftSaveTimeoutSignal(): AbortSignal | undefined {
  try {
    const signal = AbortSignal.timeout(SAVE_DRAFT_TIMEOUT_MS)
    if (typeof Request !== "function") return undefined
    new Request("http://127.0.0.1", { signal })
    return signal
  } catch {
    return undefined
  }
}

/**
 * True for figures rasterized by the PDF importer (pdf-import/raster.ts,
 * which names its outputs `figure-p<N>.png` and caps them at 2000px).
 * Recompressing them with browser-image-compression is pure main-thread work
 * with no possible gain — same PNG format, same size — so they are uploaded
 * as-is. The size guard keeps the skip bounded to plausible raster output;
 * anything larger falls back to the normal compression path.
 */
function isRasterizedFigureFile(file: File): boolean {
  return file.type === "image/png" && file.size <= 3 * 1024 * 1024 && /^figure-p\d+\.png$/.test(file.name)
}

export async function uploadImage(
  draftId: string,
  blockId: string,
  file: File,
  options?: { compress?: boolean },
): Promise<string> {
  const result = await uploadWithRetry(blockId, file, {
    type: "draft-image",
    draftId,
    compress: options?.compress ?? true,
  })
  return result.url
}

export async function saveDraft(
  id: string,
  title: string,
  pdfOptions: PdfOptions,
  blocks: Block[],
  selectedId: string | null = null,
  template?: string | null,
  agentSessionId?: string | null,
  _maxDrafts?: number,
  variables?: VariableDefinition[],
  folderId?: string | null,
): Promise<void> {
  logger.info(`[draft-storage] saveDraft — ${blocks.length} block(s), ${blocks.filter(b => b.type === "image").length} image(s)`)

  const imageBlocks = blocks.filter(b => b.type === "image" && (b.data as Record<string, unknown>).file)
  const imageUrlByBlockId = new Map<string, string>()

  for (const b of blocks.filter(b => b.type === "image")) {
    const d = b.data as Record<string, unknown>
    logger.info(`[draft-storage] image block ${b.id}: file=${typeof d.file}, imageUrl=${d.imageUrl as string}`)
  }

  if (imageBlocks.length > 0) {
    console.warn(`[draft-storage] uploading ${imageBlocks.length} image(s) before save`)
    // Bounded worker pool: same allSettled semantics as a flat map (every
    // upload runs to completion, successes and failures are collected per
    // block), but only a few requests/compressions are in flight at once.
    const uploadResults: PromiseSettledResult<string>[] = new Array(imageBlocks.length)
    let nextIndex = 0
    const uploadWorker = async (): Promise<void> => {
      while (true) {
        const index = nextIndex++
        if (index >= imageBlocks.length) return
        const block = imageBlocks[index]
        const file = (block.data as Record<string, unknown>).file as File
        try {
          const url = await uploadImage(id, block.id, file, { compress: !isRasterizedFigureFile(file) })
          imageUrlByBlockId.set(block.id, url)
          uploadResults[index] = { status: "fulfilled", value: url }
        } catch (reason) {
          uploadResults[index] = { status: "rejected", reason }
        }
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(IMAGE_UPLOAD_CONCURRENCY, imageBlocks.length) }, () => uploadWorker()),
    )

    const anySucceeded = uploadResults.some(r => r.status === "fulfilled")
    if (!anySucceeded) {
      throw new StorageError("Failed to upload images to server")
    }
    for (const result of uploadResults) {
      if (result.status === "rejected") {
        logger.warn(`[draft-storage] image upload failed after retries: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`)
      }
    }
  }

  const serialized = serializeBlocksForSave(blocks)
  if (imageUrlByBlockId.size > 0) {
    for (const block of serialized) {
      const url = imageUrlByBlockId.get(block.id)
      if (url) {
        block.data = { ...block.data, imageUrl: url }
      }
    }
  }

  for (const b of serialized.filter(b => b.type === "image")) {
    logger.info(`[draft-storage] serialized image ${b.id}: imageUrl=${b.data.imageUrl as string}`)
  }

  const body: Record<string, unknown> = {
    title,
    pdfOptions,
    blocks: serialized,
    selectedId,
    updatedAt: Date.now(),
  }
  if (template) body.template = template
  if (agentSessionId) body.agentSessionId = agentSessionId
  if (variables) body.variables = variables
  if (folderId !== undefined) body.folderId = folderId

  let res: Response
  try {
    const timeoutSignal = draftSaveTimeoutSignal()
    res = await fetch(getApiUrl(`/api/drafts/${id}`), {
      method: "PUT",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify(body),
      ...(timeoutSignal ? { signal: timeoutSignal } : {}),
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      throw new StorageError(`Failed to save draft: request timed out after ${SAVE_DRAFT_TIMEOUT_MS / 1000}s`, err)
    }
    throw new StorageError(`Failed to save draft: network error`, err)
  }

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
    throw new StorageError((errorBody.error as string) || `Failed to save draft (${res.status})`, res)
  }

  logger.info(`[draft-storage] saveDraft complete — status=${res.status}`)
}

export async function setCloudVersion(draftId: string, version: number): Promise<void> {
  try {
    await fetch(getApiUrl(`/api/drafts/${draftId}/version`), {
      method: "PUT",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify({ version }),
    })
  } catch (err) {
    logger.warn(`[draft-storage] setCloudVersion failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

export async function loadDraft(id: string): Promise<DraftOutput | null> {
  let lastErr: unknown
  // Five attempts (0.5s–2s backoff, ~5s worst case): the editor hydrates a
  // draft immediately after saving it, and a stale replica read right after
  // the write would otherwise surface as a lost draft.
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt > 0) {
      await new Promise(r => setTimeout(r, 500 * attempt))
    }
    try {
      const res = await fetch(getApiUrl(`/api/drafts/${id}`), {
        headers: apiHeaders(),
        credentials: "same-origin",
      })

      if (res.status === 404) return null
      if (!res.ok) {
        const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
        lastErr = new StorageError((errorBody.error as string) || `Failed to load draft (${res.status})`, res)
        continue
      }

      const data = await res.json() as {
        title: string
        pdfOptions: PdfOptions
        blocks: StoredBlock[]
        selectedId: string | null
        folderId?: string | null
        template?: string
        agentSessionId?: string
        variables?: VariableDefinition[]
        updatedAt: number
        _version?: number
      }

      const blocks = Array.isArray(data.blocks) ? data.blocks.map((r) => deserializeBlock(r)) : []

      if (Array.isArray(data.blocks)) {
        for (const b of data.blocks.filter(b => b.type === "image")) {
          logger.info(`[draft-storage] loaded image block ${b.id}: imageUrl=${(b.data as Record<string, unknown>).imageUrl as string}`)
        }
      }

      return {
        id,
        title: data.title,
        pdfOptions: data.pdfOptions,
        blocks,
        selectedId: data.selectedId ?? null,
        updatedAt: data.updatedAt,
        folderId: data.folderId ?? null,
        template: data.template,
        agentSessionId: data.agentSessionId,
        variables: data.variables,
        cloudVersion: data._version,
      }
    } catch (err) {
      lastErr = err
    }
  }
  throw lastErr ?? new StorageError("Failed to load draft after retries")
}

export async function loadLatestDraft(): Promise<DraftOutput | null> {
  const metas = await loadDraftMetas()
  if (metas.length === 0) return null
  return loadDraft(metas[0].id)
}

export async function loadDraftMetas(): Promise<DraftMeta[]> {
  try {
    const res = await fetch(getApiUrl("/api/drafts"), {
      headers: apiHeaders(),
      credentials: "same-origin",
    })
    if (!res.ok) return []
    const data = await res.json() as { drafts: DraftMeta[] }
    return (data.drafts ?? []).sort((a, b) => b.updatedAt - a.updatedAt)
  } catch (err) {
    reportOrSuppress(err, "loadDraftMetas")
    return []
  }
}

export async function renameDraft(id: string, newTitle: string): Promise<void> {
  const loaded = await loadDocumentForMutation(id)
  if (!loaded) {
    throw new StorageError("Draft not found")
  }

  if (loaded.format === "v1") {
    await saveDraft(
      id,
      newTitle,
      loaded.draft.pdfOptions,
      loaded.draft.blocks,
      loaded.draft.selectedId,
      loaded.draft.template,
      loaded.draft.agentSessionId,
      undefined,
      loaded.draft.variables,
      loaded.draft.folderId,
    )
    return
  }

  const now = new Date().toISOString()
  const document: UnderleafDocument = {
    ...loaded.document,
    title: newTitle,
    updatedAt: now,
  }
  try {
    await saveDocumentV2(document, { clientVersion: loaded.cloudVersion })
  } catch (err) {
    throw new StorageError("Failed to rename draft", err)
  }
}

export async function duplicateDraft(id: string): Promise<string> {
  const loaded = await loadDocumentForMutation(id)
  if (!loaded) {
    throw new StorageError("Draft not found")
  }

  const newId = crypto.randomUUID()
  const now = new Date().toISOString()
  if (loaded.format === "v1") {
    const blocks = loaded.draft.blocks.map((block) => ({ ...block, id: crypto.randomUUID() }))
    await saveDraft(
      newId,
      `${loaded.draft.title} (copy)`,
      loaded.draft.pdfOptions,
      blocks,
      null,
      loaded.draft.template,
      loaded.draft.agentSessionId,
      undefined,
      loaded.draft.variables,
      loaded.draft.folderId,
    )
    return newId
  }

  const content = loaded.document.content.map((node) => ({ ...node, id: crypto.randomUUID() }))
  await saveDocumentV2({
    ...loaded.document,
    id: newId,
    title: `${loaded.document.title} (copy)`,
    content,
    createdAt: now,
    updatedAt: now,
  })
  return newId
}

export async function deleteDraft(id: string): Promise<void> {
  const res = await fetch(getApiUrl(`/api/drafts/${id}`), {
    method: "DELETE",
    headers: apiHeaders(),
    credentials: "same-origin",
  })
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
    throw new StorageError((errorBody.error as string) || `Failed to delete draft (${res.status})`, res)
  }
}

export async function deleteDrafts(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const res = await fetch(getApiUrl("/api/drafts"), {
    method: "DELETE",
    headers: apiHeaders(),
    credentials: "same-origin",
    body: JSON.stringify({ ids }),
  })
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
    throw new StorageError((errorBody.error as string) || `Failed to delete drafts (${res.status})`, res)
  }
}

export const snapshotThrottleMap = new Map<string, number>()

export async function saveVersionSnapshot(
  draftId: string,
  title: string,
  blocks: Block[],
  selectedId: string | null,
  pdfOptions: PdfOptions,
  variables?: VariableDefinition[],
  options?: {
    type?: SnapshotType
    parentSnapshotId?: string
    label?: string
  },
): Promise<string> {
  const now = Date.now()
  const lastCall = snapshotThrottleMap.get(draftId)
  if (lastCall && now - lastCall < 2000) {
    return ""
  }
  snapshotThrottleMap.set(draftId, now)

  const serializedBlocks = serializeBlocksForSave(blocks)
  const snapshotId = crypto.randomUUID()
  const snapshot: VersionSnapshot = {
    id: snapshotId,
    draftId,
    timestamp: now,
    title,
    blockCount: blocks.length,
    type: options?.type ?? "auto_save",
    parentSnapshotId: options?.parentSnapshotId,
    label: options?.label,
    data: { blocks: serializedBlocks, title, selectedId, pdfOptions, variables },
  }

  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/snapshots`), {
      method: "POST",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify(snapshot),
    })

    if (!res.ok) {
      // A returned id is used as a parent pointer by later snapshots, so only
      // expose it when this snapshot actually exists server-side. Rejections
      // remain best-effort failures and must not surface as autosave errors.
      if (res.status !== 429) {
        reportOrSuppress(res, "saveVersionSnapshot")
      }
      return ""
    }
    return snapshotId
  } catch (err) {
    reportOrSuppress(err, "saveVersionSnapshot")
    return ""
  }
}

export async function getVersionSnapshots(draftId: string): Promise<VersionSnapshot[]> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/snapshots`), {
      headers: apiHeaders(),
      credentials: "same-origin",
    })
    if (!res.ok) return []
    const data = await res.json() as { snapshots: VersionSnapshot[] }
    return (data.snapshots ?? [])
      .filter(v => v.draftId === draftId)
      .sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
  } catch (err) {
    reportOrSuppress(err, "getVersionSnapshots")
    return []
  }
}

export async function getGlobalVersionMetas(): Promise<{ id: string; draftId: string; timestamp: number; title: string; blockCount: number; type: string }[]> {
  try {
    const res = await fetch(getApiUrl("/api/drafts/snapshots"), {
      headers: apiHeaders(),
      credentials: "same-origin",
    })
    if (!res.ok) return []
    const data = await res.json() as { snapshots: { id: string; draftId: string; timestamp: number; title: string; blockCount: number; type: string }[] }
    return data.snapshots ?? []
  } catch (err) {
    reportOrSuppress(err, "getGlobalVersionMetas")
    return []
  }
}

export async function getSnapshotChain(draftId: string): Promise<VersionSnapshot[]> {
  const snapshots = await getVersionSnapshots(draftId)
  const sorted = snapshots.sort((a, b) => a.timestamp - b.timestamp)
  const byParent = new Map<string, VersionSnapshot>()
  const roots: VersionSnapshot[] = []
  for (const s of sorted) {
    if (s.parentSnapshotId) {
      byParent.set(s.parentSnapshotId, s)
    } else {
      roots.push(s)
    }
  }
  if (roots.length === 0) return []
  const primaryRoot = roots.reduce((a, b) => a.timestamp < b.timestamp ? a : b)
  const chain: VersionSnapshot[] = [primaryRoot]
  let current = primaryRoot
  const visited = new Set<string>()
  visited.add(current.id)
  while (byParent.has(current.id)) {
    current = byParent.get(current.id)!
    if (visited.has(current.id)) {
      break
    }
    visited.add(current.id)
    chain.push(current)
  }
  return chain
}

export async function restoreBlocksFromSnapshot(snapshot: VersionSnapshot): Promise<Block[]> {
  return snapshot.data.blocks.map((r) => deserializeBlock(r))
}

export async function deleteVersionSnapshot(snapshotId: string, draftId?: string): Promise<void> {
  if (!draftId) return
  try {
    await fetch(getApiUrl(`/api/drafts/${draftId}/snapshots/${snapshotId}`), {
      method: "DELETE",
      headers: apiHeaders(),
      credentials: "same-origin",
    })
  } catch (err) {
    reportOrSuppress(err, "deleteVersionSnapshot")
  }
}

export interface ChatSessionCache {
  sessionId: string
  messages: Array<{ role: "user" | "assistant"; content: string }>
  blocks: Block[]
  title: string
  pdfOptions: PdfOptions
  updatedAt: number
}

const chatSessionCache = new Map<string, ChatSessionCache>()

export async function cacheChatSession(session: ChatSessionCache): Promise<void> {
  chatSessionCache.set(session.sessionId, session)
}

export async function getCachedChatSession(sessionId: string): Promise<ChatSessionCache | null> {
  return chatSessionCache.get(sessionId) ?? null
}

export async function deleteCachedChatSession(sessionId: string): Promise<void> {
  chatSessionCache.delete(sessionId)
}

function reportOrSuppress(err: unknown, context: string) {
  onStorageError?.(err, context)
}
