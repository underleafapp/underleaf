import { getApiUrl } from "@/lib/api-url"
import { getUserId } from "@/lib/utils"
import { getStorage, fileToBase64 } from "@/lib/storage-adapter"
import { revokeImageUrls, setCloudVersion, getVersionSnapshots } from "@/lib/draft-storage"
import type { Block } from "@/types/block"
import type { PdfOptions } from "@/lib/api"
import type { VersionSnapshot } from "@/lib/draft-storage"

let _syncEnabled = false
let _onPermissionRevoked: ((draftId: string) => void) | null = null

export function onPermissionRevoked(cb: ((draftId: string) => void) | null): void {
  _onPermissionRevoked = cb
}

export function setSyncEnabled(enabled: boolean): void {
  _syncEnabled = enabled
}

function apiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": getUserId(),
  }
}

interface DraftMetaRemote {
  id: string
  title: string
  updatedAt: number
  blockCount: number
  version?: number
}

export interface PushDraftInput {
  id: string
  title: string
  pdfOptions: PdfOptions
  blocks: Block[]
  selectedId: string | null
  updatedAt: number
  template?: string
  agentSessionId?: string
  clientVersion?: number
}

function patchBlocksOnCloud(draftId: string, blocks: Block[], selectedId: string | null, clientVersion?: number): Promise<Response> {
  const serialized = serializeBlocks(blocks)
  const patches = serialized.map(b => ({
    blockId: b.id as string,
    data: b.data as Record<string, unknown>,
  }))

  const body: Record<string, unknown> = { patches }
  if (clientVersion !== undefined) body.clientVersion = clientVersion
  if (selectedId !== undefined) body.selectedId = selectedId

  return fetch(getApiUrl(`/api/drafts/${draftId}/blocks`), {
    method: "PATCH",
    headers: apiHeaders(),
    credentials: "same-origin",
    body: JSON.stringify(body),
  })
}

function serializeBlocks(blocks: Block[]): Record<string, unknown>[] {
  return blocks.map(b => {
    if (b.type === "image") {
      const { file, preview, ...rest } = b.data as Record<string, unknown> & { file: File | null; preview: string }
      return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: rest, _hasImage: !!file }
    }
    return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: b.data as Record<string, unknown> }
  })
}

async function fetchRemoteDraftList(): Promise<DraftMetaRemote[]> {
  try {
    const res = await fetch(getApiUrl("/api/drafts"), {
      headers: apiHeaders(),
      credentials: "same-origin",
    })
    if (!res.ok) return []
    const data = (await res.json()) as { drafts: DraftMetaRemote[] }
    return data.drafts ?? []
  } catch {
    return []
  }
}

export async function pushDraftToCloud(draft: PushDraftInput): Promise<void> {
  if (!_syncEnabled) return

  const serializedBlocks = serializeBlocks(draft.blocks)

  const body: Record<string, unknown> = {
    title: draft.title,
    pdfOptions: draft.pdfOptions,
    blocks: serializedBlocks,
    selectedId: draft.selectedId,
    template: draft.template,
    agentSessionId: draft.agentSessionId,
    updatedAt: draft.updatedAt,
  }
  if (draft.clientVersion !== undefined) {
    body.clientVersion = draft.clientVersion
  }

  const res = await fetch(getApiUrl(`/api/drafts/${draft.id}`), {
    method: "PUT",
    headers: apiHeaders(),
    credentials: "same-origin",
    body: JSON.stringify(body),
  })

  if (res.status === 401) return

  if (res.status === 403) {
    _onPermissionRevoked?.(draft.id)
    return
  }

  if (res.status === 409) {
    const errorBody = await res.json().catch(() => ({})) as { currentVersion?: number; message?: string }
    throw new ConflictError(errorBody.currentVersion ?? 0, errorBody.message ?? "Version conflict")
  }

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
    throw new Error((errorBody.error as string) || "Failed to save draft to cloud")
  }

  const result = await res.json() as { success: boolean; version?: number }

  if (result.version) {
    await setCloudVersion(draft.id, result.version)
  }

  for (const block of draft.blocks) {
    if (block.type === "image") {
      const file = (block.data as Record<string, unknown>).file as File | null
      if (file) {
        await uploadImage(draft.id, block.id, file)
      }
    }
  }
}

export class ConflictError extends Error {
  constructor(
    public readonly currentVersion: number,
    message: string,
  ) {
    super(message)
    this.name = "ConflictError"
  }
}

async function uploadImage(draftId: string, blockId: string, file: File): Promise<void> {
  const res = await fetch(getApiUrl(`/api/drafts/${draftId}/images/${blockId}`), {
    method: "PUT",
    headers: {
      "x-user-id": getUserId(),
      "Content-Type": file.type,
      "x-filename": file.name,
    },
    credentials: "same-origin",
    body: file,
  })

  if (res.status === 401) return
  if (!res.ok) throw new Error("Failed to upload image")
}

export async function pullDraftFromCloud(id: string): Promise<void> {
  if (!_syncEnabled) return

  const res = await fetch(getApiUrl(`/api/drafts/${id}`), {
    headers: apiHeaders(),
    credentials: "same-origin",
  })
  if (!res.ok) return

  const data = (await res.json()) as {
    title: string
    pdfOptions: PdfOptions
    blocks: Record<string, unknown>[]
    selectedId: string | null
    template?: string
    agentSessionId?: string
    updatedAt: number
    _version?: number
  }

  const blocks: Block[] = []
  for (const b of data.blocks) {
    if (b.type === "image" && b._hasImage) {
      const imgRes = await fetch(getApiUrl(`/api/drafts/${id}/images/${b.id}`), {
        headers: { "x-user-id": getUserId() },
        credentials: "same-origin",
      })
      if (imgRes.ok) {
        const blob = await imgRes.blob()
        const filename = imgRes.headers.get("x-filename") || `image.${blob.type.split("/")[1] || "png"}`
        const file = new File([blob], filename, { type: blob.type })
        const preview = URL.createObjectURL(file)
        blocks.push({ id: b.id as string, type: "image", name: b.name as string | undefined, disabled: b.disabled as boolean | undefined, data: { ...(b.data as Record<string, unknown>), file, preview } } as unknown as Block)
      } else {
        blocks.push({ id: b.id as string, type: "image", name: b.name as string | undefined, disabled: b.disabled as boolean | undefined, data: { ...(b.data as Record<string, unknown>), file: null, preview: "" } } as unknown as Block)
      }
    } else {
      blocks.push({ id: b.id as string, type: b.type as Block["type"], name: b.name as string | undefined, disabled: b.disabled as boolean | undefined, data: b.data as Record<string, unknown> } as unknown as Block)
    }
  }

  const storage = getStorage()
  await storage.save(id, data.title, data.pdfOptions, blocks, data.selectedId, data.template, data.agentSessionId)
  if (data._version) {
    await storage.setCloudVersion(id, data._version)
  }
  revokeImageUrls(blocks)
}

export async function deleteDraftFromCloud(id: string): Promise<void> {
  if (!_syncEnabled) return

  try {
    await fetch(getApiUrl(`/api/drafts/${id}`), {
      method: "DELETE",
      headers: apiHeaders(),
      credentials: "same-origin",
    })
  } catch {
    // best-effort
  }
}

export async function loginSync(): Promise<void> {
  if (!_syncEnabled) return

  const storage = getStorage()
  const localMetas = await storage.list()
  const remoteMetas = await fetchRemoteDraftList()

  const localMap = new Map(localMetas.map(m => [m.id, m]))
  const remoteMap = new Map(remoteMetas.map(m => [m.id, m]))

  const storageErrors: string[] = []

  for (const local of localMetas) {
    const remote = remoteMap.get(local.id)
    if (!remote) {
      // Local-only draft — push to cloud
      try {
        const draft = await storage.load(local.id)
        if (draft) {
          await pushDraftToCloud({
            id: draft.id,
            title: draft.title,
            pdfOptions: draft.pdfOptions,
            blocks: draft.blocks,
            selectedId: draft.selectedId,
            updatedAt: draft.updatedAt,
            template: draft.template,
            agentSessionId: draft.agentSessionId,
            clientVersion: draft.cloudVersion,
          })
        }
      } catch (err) {
        storageErrors.push(`Failed to push draft ${local.id}: ${err instanceof Error ? err.message : String(err)}`)
      }
    } else {
      // Both local and remote exist — use version-based comparison
      const localVersion = local.version ?? 0
      const remoteVersion = remote.version ?? 0
      if (remoteVersion > localVersion) {
        // Remote is newer — pull
        try {
          await pullDraftFromCloud(remote.id)
        } catch (err) {
          storageErrors.push(`Failed to pull draft ${remote.id}: ${err instanceof Error ? err.message : String(err)}`)
        }
      } else if (localVersion === remoteVersion && local.updatedAt > remote.updatedAt) {
        // Same version but local has newer timestamp — push
        try {
          const draft = await storage.load(local.id)
          if (draft) {
            await pushDraftToCloud({
              id: draft.id,
              title: draft.title,
              pdfOptions: draft.pdfOptions,
              blocks: draft.blocks,
              selectedId: draft.selectedId,
              updatedAt: draft.updatedAt,
              template: draft.template,
              agentSessionId: draft.agentSessionId,
              clientVersion: localVersion || undefined,
            })
          }
        } catch (err) {
          storageErrors.push(`Failed to push draft ${local.id}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
      // If remoteVersion < localVersion, local is ahead — skip, next auto-sync will push it
    }
    await new Promise(r => setTimeout(r, 100))
  }

  for (const remote of remoteMetas) {
    const local = localMap.get(remote.id)
    if (!local) {
      // Remote-only — pull
      try {
        await pullDraftFromCloud(remote.id)
      } catch (err) {
        storageErrors.push(`Failed to pull draft ${remote.id}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    await new Promise(r => setTimeout(r, 100))
  }

  if (storageErrors.length > 0) {
    console.warn("Sync errors:", storageErrors)
  }
}

export async function migrateLocalDrafts(): Promise<{ imported: number; skipped: number }> {
  if (!_syncEnabled) return { imported: 0, skipped: 0 }

  const storage = getStorage()
  const metas = await storage.list()

  const drafts = []
  for (const meta of metas) {
    try {
      const draft = await storage.load(meta.id)
      if (!draft) continue

      const images: Array<{ blockId: string; contentType: string; filename: string; base64: string }> = []
      for (const block of draft.blocks) {
        if (block.type === "image") {
          const file = (block.data as Record<string, unknown>).file as File | null
          if (file) {
            const base64 = await fileToBase64(file)
            images.push({
              blockId: block.id,
              contentType: file.type,
              filename: file.name,
              base64,
            })
          }
        }
      }

      const serializedBlocks = serializeBlocks(draft.blocks)

      drafts.push({
        id: draft.id,
        title: draft.title,
        blocks: serializedBlocks,
        pdfOptions: draft.pdfOptions,
        selectedId: draft.selectedId,
        template: draft.template,
        agentSessionId: draft.agentSessionId,
        updatedAt: draft.updatedAt,
        images: images.length > 0 ? images : undefined,
      })
    } catch {
      continue
    }
  }

  if (drafts.length === 0) return { imported: 0, skipped: 0 }

  const res = await fetch(getApiUrl("/api/drafts/migrate"), {
    method: "POST",
    headers: apiHeaders(),
    credentials: "same-origin",
    body: JSON.stringify({ drafts }),
  })

  if (!res.ok) throw new Error("Migration failed")
  return (await res.json()) as { imported: number; skipped: number }
}

async function pushSnapshotToCloud(snapshot: VersionSnapshot): Promise<void> {
  if (!_syncEnabled) return
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${snapshot.draftId}/snapshots`), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": getUserId(),
      },
      credentials: "same-origin",
      body: JSON.stringify({
        id: snapshot.id,
        draftId: snapshot.draftId,
        timestamp: snapshot.timestamp,
        title: snapshot.title,
        blockCount: snapshot.blockCount,
        type: snapshot.type,
        agentSessionId: snapshot.agentSessionId,
        agentTurnIndex: snapshot.agentTurnIndex,
        parentSnapshotId: snapshot.parentSnapshotId,
        label: snapshot.label,
        data: snapshot.data,
      }),
    })
    if (res.status === 401) return
    if (!res.ok) console.warn("[draft-sync] Failed to push snapshot")
  } catch {}
}

export async function pushSnapshotsToCloud(draftId: string): Promise<void> {
  if (!_syncEnabled) return
  try {
    const snaps = await getVersionSnapshots(draftId)
    for (const snap of snaps) {
      await pushSnapshotToCloud(snap)
    }
  } catch {}
}

export async function pullSnapshotsFromCloud(draftId: string): Promise<void> {
  if (!_syncEnabled) return
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/snapshots`), {
      headers: { "x-user-id": getUserId() },
      credentials: "same-origin",
    })
    if (!res.ok) return
    const data = await res.json() as { snapshots: VersionSnapshot[] }
    if (!data.snapshots?.length) return
    const storage = getStorage()
    const localSnaps = await storage.getVersionSnapshots(draftId)
    const localIds = new Set(localSnaps.map(s => s.id))
    for (const snap of data.snapshots) {
      if (!localIds.has(snap.id)) {
        await storage.saveVersionSnapshot(
          draftId, snap.title,
          snap.data.blocks.map(b => ({ id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: b.data })) as Block[],
          snap.data.selectedId, snap.data.pdfOptions as PdfOptions, snap.data.variables,
          { type: snap.type, agentSessionId: snap.agentSessionId, agentTurnIndex: snap.agentTurnIndex, parentSnapshotId: snap.parentSnapshotId, label: snap.label },
        )
      }
    }
  } catch {}
}

let autoSyncTimeout: ReturnType<typeof setTimeout> | null = null

export function scheduleAutoSync(draftId: string, delayMs = 2000): void {
  if (!_syncEnabled) return

  if (autoSyncTimeout) clearTimeout(autoSyncTimeout)
  autoSyncTimeout = setTimeout(() => {
    autoSyncTimeout = null
    const storage = getStorage()
    storage.load(draftId).then(async draft => {
      if (!draft) return
      try {
        const res = await patchBlocksOnCloud(draft.id, draft.blocks, draft.selectedId, draft.cloudVersion)
        if (res.status === 401) return
        if (res.status === 403) { _onPermissionRevoked?.(draft.id); return }
        if (res.status === 409) {
          const body = await res.json().catch(() => ({})) as { currentVersion?: number }
          if (body.currentVersion) await setCloudVersion(draft.id, body.currentVersion)
          return
        }
        if (res.ok) {
          const body = await res.json() as { version?: number }
          if (body.version) await setCloudVersion(draft.id, body.version)
        }
      } catch {}
      // Also push snapshots to cloud
      pushSnapshotsToCloud(draftId).catch(() => {})
    }).catch(() => {})
  }, delayMs)
}