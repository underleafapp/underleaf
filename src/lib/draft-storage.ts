import { getApiUrl } from "@/lib/api-url"
import { useAuthStore } from "@/lib/auth-store"
import { logger } from "@/lib/client-logger"
import type { Block, BlockType, VariableDefinition } from "@/types/block"
import type { PdfOptions } from "@/lib/api"
import { uploadWithRetry } from "@/lib/upload-service"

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
}

export function apiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": useAuthStore.getState().effectiveUserId,
  }
}

function serializeBlocksForSave(blocks: Block[]): StoredBlock[] {
  return blocks.map((b) => {
    if (b.type === "image") {
      const { file, preview, ...rest } = b.data as Record<string, unknown> & { file: File | null; preview: string }
      return { id: b.id, type: "image", name: b.name, disabled: b.disabled, data: rest }
    }
    return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: { ...b.data as Record<string, unknown> } }
  })
}

function deserializeBlock(r: StoredBlock): Block {
  if (r.type === "image") {
    const data = { ...r.data, file: null, preview: "" }
    return { id: r.id, type: "image", name: r.name, disabled: r.disabled, data } as unknown as Block
  }
  return { id: r.id, type: r.type, name: r.name, disabled: r.disabled, data: r.data } as unknown as Block
}

export async function uploadImage(draftId: string, blockId: string, file: File): Promise<string> {
  const result = await uploadWithRetry(blockId, file, {
    type: "draft-image",
    draftId,
    compress: true,
  })
  return result.url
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
  logger.info(`[draft-storage] saveDraft — ${blocks.length} block(s), ${blocks.filter(b => b.type === "image").length} image(s)`)

  const imageBlocks = blocks.filter(b => b.type === "image" && (b.data as Record<string, unknown>).file)
  const imageUrlByBlockId = new Map<string, string>()

  for (const b of blocks.filter(b => b.type === "image")) {
    const d = b.data as Record<string, unknown>
    logger.info(`[draft-storage] image block ${b.id}: file=${typeof d.file}, imageUrl=${d.imageUrl as string}`)
  }

  if (imageBlocks.length > 0) {
    console.warn(`[draft-storage] uploading ${imageBlocks.length} image(s) before save`)
    const uploadResults = await Promise.allSettled(
      imageBlocks.map(async (b) => {
        const file = (b.data as Record<string, unknown>).file as File
        const url = await uploadImage(id, b.id, file)
        imageUrlByBlockId.set(b.id, url)
      }),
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

      const blocks = data.blocks.map((r) => deserializeBlock(r))

      for (const b of data.blocks.filter(b => b.type === "image")) {
        logger.info(`[draft-storage] loaded image block ${b.id}: imageUrl=${(b.data as Record<string, unknown>).imageUrl as string}`)
      }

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

    if (!res.ok && res.status !== 429) {
      // Snapshots are best-effort recovery points — a rejection (e.g. the
      // document exceeds the server's snapshot size cap) must never surface as
      // a failed autosave. Log it and continue without a snapshot.
      reportOrSuppress(res, "saveVersionSnapshot")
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
  } catch (err) {
    logger.warn(`[draft-storage] cacheChatSession failed: ${err instanceof Error ? err.message : String(err)}`)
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
  } catch (err) {
    logger.warn(`[draft-storage] getCachedChatSession failed: ${err instanceof Error ? err.message : String(err)}`)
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
  } catch (err) {
    logger.warn(`[draft-storage] deleteCachedChatSession failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function reportOrSuppress(err: unknown, context: string): void {
  if (onStorageError) {
    onStorageError(err, context)
  }
  logger.warn(`[draft-storage] ${context} failed: ${err instanceof Error ? err.message : String(err)}`)
}
