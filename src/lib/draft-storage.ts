import { getApiUrl } from "@/lib/api-url"
import { getUserId } from "@/lib/utils"
import type { Block, BlockType, VariableDefinition } from "@/types/block"
import type { PdfOptions } from "@/lib/api"

export class StorageError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message)
    this.name = "StorageError"
  }
}

async function withRetry<T>(fn: () => Promise<T>, label: string, maxAttempts = 3): Promise<T> {
  let lastErr: unknown
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) {
      await new Promise(r => setTimeout(r, 500 * attempt))
    }
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      if (attempt < maxAttempts - 1) {
        console.warn(`[draft-storage] retry ${attempt + 1}/${maxAttempts} for ${label}:`, err instanceof Error ? err.message : String(err))
      }
    }
  }
  throw lastErr
}

export function isQuotaError(error: unknown): boolean {
  return error instanceof DOMException && (
    error.name === "QuotaExceededError" ||
    error.name === "NS_ERROR_DOM_QUOTA_REACHED"
  )
}

export function isDataCloneError(error: unknown): boolean {
  return error instanceof DOMException && (
    error.name === "DataCloneError" ||
    error.name === "DataCloneError"
  )
}

export function isBlobStorageError(error: unknown): boolean {
  return error instanceof DOMException && (
    error.name === "BlobUrlStoreFull" ||
    error.message?.includes("blob") ||
    error.message?.includes("storage")
  ) || false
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

interface FetchedImage {
  blob: Blob
  name: string
  type: string
}

function apiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": getUserId(),
  }
}

function serializeBlocksForSave(blocks: Block[], failedImageUploads?: Set<string>): StoredBlock[] {
  return blocks.map((b) => {
    if (b.type === "image") {
      const { file, preview, ...rest } = b.data as Record<string, unknown> & { file: File | null; preview: string }
      const hasImage = !!file && !failedImageUploads?.has(b.id)
      return { id: b.id, type: "image", name: b.name, disabled: b.disabled, data: rest, _hasImage: hasImage }
    }
    return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: { ...b.data as Record<string, unknown> } }
  })
}

function deserializeBlock(r: StoredBlock, imageMap?: ReadonlyMap<string, FetchedImage>): Block {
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

async function fetchImageMap(draftId: string, blockIds: string[]): Promise<Map<string, FetchedImage>> {
  const map = new Map<string, FetchedImage>()
  if (blockIds.length === 0) return map

  const results = await Promise.allSettled(
    blockIds.map(blockId =>
      withRetry(async () => {
        const res = await fetch(getApiUrl(`/api/drafts/${draftId}/images/${blockId}`), {
          headers: { "x-user-id": getUserId() },
          credentials: "same-origin",
        })
        if (!res.ok) throw new StorageError(`Failed to fetch image for block ${blockId} (${res.status})`, res)
        const blob = await res.blob()
        const name = res.headers.get("x-filename") || `image.${blob.type.split("/")[1] || "png"}`
        return { blockId, blob, name, type: blob.type }
      }, `fetch-image-${blockId}`),
    ),
  )

  for (const result of results) {
    if (result.status === "fulfilled" && result.value) {
      map.set(result.value.blockId, { blob: result.value.blob, name: result.value.name, type: result.value.type })
    }
  }

  return map
}

function collectImageBlockIds(blocks: StoredBlock[]): string[] {
  const ids: string[] = []
  for (const b of blocks) {
    if (b._hasImage) ids.push(b.id)
  }
  return ids
}

export async function saveDraft(
  id: string,
  title: string,
  pdfOptions: PdfOptions,
  blocks: Block[],
  selectedId: string | null = null,
  template?: string,
  agentSessionId?: string,
  _maxDrafts?: number,
  variables?: VariableDefinition[],
): Promise<void> {
  const imageBlocks = blocks.filter(b => b.type === "image" && (b.data as Record<string, unknown>).file)
  const failedUploads = new Set<string>()

  if (imageBlocks.length > 0) {
    const uploadResults = await Promise.allSettled(
      imageBlocks.map(b =>
        withRetry(async () => {
          const file = (b.data as Record<string, unknown>).file as File
          const imgRes = await fetch(getApiUrl(`/api/drafts/${id}/images/${b.id}`), {
            method: "PUT",
            headers: {
              "x-user-id": getUserId(),
              "Content-Type": file.type,
              "x-filename": file.name,
            },
            credentials: "same-origin",
            body: file,
          })
          if (!imgRes.ok) {
            throw new StorageError(`Failed to upload image for block ${b.id} (${imgRes.status})`, imgRes)
          }
        }, `upload-image-${b.id}`),
      ),
    )

    for (let i = 0; i < uploadResults.length; i++) {
      const r = uploadResults[i]
      if (r.status === "rejected") {
        failedUploads.add(imageBlocks[i].id)
        console.warn(`[draft-storage] image upload failed for block ${imageBlocks[i].id}:`, r.reason instanceof Error ? r.reason.message : String(r.reason))
      }
    }
  }

  if (failedUploads.size > 0) {
    console.warn(`[draft-storage] ${failedUploads.size} image upload(s) failed, saving draft without _hasImage for those blocks`)
  }

  const serialized = serializeBlocksForSave(blocks, failedUploads)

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

  const res = await fetch(getApiUrl(`/api/drafts/${id}`), {
    method: "PUT",
    headers: apiHeaders(),
    credentials: "same-origin",
    body: JSON.stringify(body),
  })

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
    throw new StorageError((errorBody.error as string) || `Failed to save draft (${res.status})`, res)
  }
}

export async function setCloudVersion(draftId: string, version: number): Promise<void> {
  try {
    await fetch(getApiUrl(`/api/drafts/${draftId}/version`), {
      method: "PUT",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify({ version }),
    })
  } catch {
    // Cloud version tracking is best-effort
  }
}

export async function loadDraft(id: string): Promise<DraftOutput | null> {
  let lastErr: unknown
  for (let attempt = 0; attempt < 3; attempt++) {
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
        template?: string
        agentSessionId?: string
        updatedAt: number
        _version?: number
      }

      const imageBlockIds = collectImageBlockIds(data.blocks)
      const imageMap = await fetchImageMap(id, imageBlockIds)
      const blocks = data.blocks.map((r) => deserializeBlock(r, imageMap))

      return {
        id,
        title: data.title,
        pdfOptions: data.pdfOptions,
        blocks,
        selectedId: data.selectedId ?? null,
        updatedAt: data.updatedAt,
        template: data.template,
        agentSessionId: data.agentSessionId,
        variables: undefined,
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
  const draft = await loadDraft(id)
  if (!draft) throw new StorageError("Draft not found")
  await saveDraft(id, newTitle, draft.pdfOptions, draft.blocks, draft.selectedId, draft.template, draft.agentSessionId, undefined, draft.variables)
}

export async function duplicateDraft(id: string): Promise<string> {
  const draft = await loadDraft(id)
  if (!draft) throw new StorageError("Draft not found")
  const newId = crypto.randomUUID()
  await saveDraft(newId, `${draft.title} (copy)`, draft.pdfOptions, draft.blocks, null, draft.template, draft.agentSessionId, undefined, draft.variables)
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

    if (!res.ok && res.status !== 429) {
      const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
      throw new StorageError((errorBody.error as string) || `Failed to save snapshot (${res.status})`, res)
    }
    return snapshotId
  } catch (err) {
    if (err instanceof StorageError) throw err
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
  const imageBlockIds = collectImageBlockIds(snapshot.data.blocks)
  const imageMap = await fetchImageMap(snapshot.draftId, imageBlockIds)
  return snapshot.data.blocks.map((r) => deserializeBlock(r, imageMap))
}

export async function deleteVersionSnapshot(id: string, draftId?: string): Promise<void> {
  if (!draftId) return
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/snapshots`), {
      method: "DELETE",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify({ id }),
    })
    if (!res.ok && res.status !== 404) {
      reportOrSuppress(res, "deleteVersionSnapshot")
    }
  } catch (err) {
    reportOrSuppress(err, "deleteVersionSnapshot")
  }
}

interface CachedChatData {
  sessionId: string
  entries: unknown[]
  sessionName: string
  status: string
  updatedAt: number
}

export async function cacheChatSession(sessionId: string, data: { entries: unknown[]; sessionName: string; status: string }): Promise<void> {
  try {
    const payload = { sessionId, ...data, updatedAt: Date.now() }
    await fetch(getApiUrl(`/api/agent/sessions/${sessionId}/cache`), {
      method: "PUT",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify(payload),
    })
  } catch {
    // Chat session caching is best-effort
  }
}

export async function getCachedChatSession(sessionId: string): Promise<CachedChatData | null> {
  try {
    const res = await fetch(getApiUrl(`/api/agent/sessions/${sessionId}/cache`), {
      headers: apiHeaders(),
      credentials: "same-origin",
    })
    if (!res.ok) return null
    return await res.json() as CachedChatData
  } catch {
    return null
  }
}

export async function deleteCachedChatSession(sessionId: string): Promise<void> {
  try {
    await fetch(getApiUrl(`/api/agent/sessions/${sessionId}/cache`), {
      method: "DELETE",
      headers: apiHeaders(),
      credentials: "same-origin",
    })
  } catch {
    // Best-effort cleanup
  }
}

function reportOrSuppress(err: unknown, context: string): void {
  if (onStorageError) {
    onStorageError(err, context)
  }
}
