import { getApiUrl, apiHeaders } from "./cloud-document-transport"
import { DocumentStorageError, type DocumentSnapshotType } from "./document-storage-types"
import { KeyedOperationQueue } from "./operation-queue"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA, type UnderleafDocument } from "./schema"
import type { ElectronDocumentFilePort } from "./electron-file-port"
import { ElectronDocumentPathService } from "./electron-document-path"
import { logger } from "@/lib/client-logger"

export interface DocumentSnapshotData {
  content: UnderleafDocument["content"]
  title: string
  publishing: UnderleafDocument["publishing"]
  variables: UnderleafDocument["variables"]
}

export interface DocumentVersionSnapshot {
  id: string
  draftId: string
  timestamp: number
  title: string
  nodeCount: number
  type: DocumentSnapshotType
  parentSnapshotId?: string
  label?: string
  agentSessionId?: string
  agentTurnIndex?: number
  data: DocumentSnapshotData
}

export interface SaveDocumentSnapshotOptions {
  type?: DocumentSnapshotType
  label?: string
  agentSessionId?: string
  agentTurnIndex?: number
  parentSnapshotId?: string
}

export interface SnapshotRetentionPolicy {
  /** Auto snapshots created within this window are coalesced. */
  autoSaveThrottleMs: number
  /** Local sidecars have an explicit bound; cloud retention is server-owned. */
  maxSnapshots?: number
}

export const CLOUD_SNAPSHOT_RETENTION: SnapshotRetentionPolicy = {
  autoSaveThrottleMs: 2_000,
}

export const ELECTRON_SNAPSHOT_RETENTION: SnapshotRetentionPolicy = {
  autoSaveThrottleMs: 2_000,
  maxSnapshots: 50,
}

export interface SnapshotRepository {
  readonly retentionPolicy: SnapshotRetentionPolicy
  save(draftId: string, data: DocumentSnapshotData, options?: SaveDocumentSnapshotOptions): Promise<string>
  load(draftId: string): Promise<DocumentVersionSnapshot[]>
}

function sortedSnapshots(snapshots: DocumentVersionSnapshot[]): DocumentVersionSnapshot[] {
  return snapshots.sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
}

/** Shared boundary decoder for both cloud responses and local sidecars. */
export function decodeSnapshotEnvelope(value: unknown, draftId?: string): DocumentVersionSnapshot | null {
  if (typeof value !== "object" || value === null) return null
  const candidate = value as Record<string, unknown>

  if (typeof candidate.id !== "string" || candidate.id.length === 0) return null
  if (typeof candidate.draftId !== "string" || candidate.draftId.length === 0) return null
  if (draftId !== undefined && candidate.draftId !== draftId) return null
  if (typeof candidate.timestamp !== "number" || !Number.isFinite(candidate.timestamp)) return null
  if (typeof candidate.title !== "string") return null
  if (typeof candidate.nodeCount !== "number" || !Number.isInteger(candidate.nodeCount) || candidate.nodeCount < 0) return null
  if (candidate.type !== "manual_save" && candidate.type !== "auto_save") return null
  if (candidate.label !== undefined && candidate.label !== null && typeof candidate.label !== "string") return null
  if (candidate.agentSessionId !== undefined && candidate.agentSessionId !== null && typeof candidate.agentSessionId !== "string") return null
  if (candidate.agentTurnIndex !== undefined && candidate.agentTurnIndex !== null && typeof candidate.agentTurnIndex !== "number") return null
  if (candidate.parentSnapshotId !== undefined && candidate.parentSnapshotId !== null && typeof candidate.parentSnapshotId !== "string") return null

  const parsedData = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(candidate.data)
  if (!parsedData.success) return null

  const decoded: DocumentVersionSnapshot = {
    id: candidate.id,
    draftId: candidate.draftId,
    timestamp: candidate.timestamp,
    title: candidate.title,
    nodeCount: candidate.nodeCount,
    type: candidate.type,
    data: parsedData.data,
  }
  if (typeof candidate.label === "string") decoded.label = candidate.label
  if (typeof candidate.agentSessionId === "string") decoded.agentSessionId = candidate.agentSessionId
  if (typeof candidate.agentTurnIndex === "number") decoded.agentTurnIndex = candidate.agentTurnIndex
  if (typeof candidate.parentSnapshotId === "string") decoded.parentSnapshotId = candidate.parentSnapshotId
  return decoded
}

function makeSnapshot(
  draftId: string,
  data: DocumentSnapshotData,
  options: SaveDocumentSnapshotOptions,
  lastAutoSave: Map<string, number>,
  policy: SnapshotRetentionPolicy,
): DocumentVersionSnapshot | null {
  const parsedData = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(data)
  if (!parsedData.success) {
    logger.warn(`[document/snapshots] refusing invalid V2 snapshot for ${draftId}`)
    return null
  }

  const now = Date.now()
  if (options.type !== "manual_save") {
    const lastCall = lastAutoSave.get(draftId)
    if (lastCall !== undefined && now - lastCall < policy.autoSaveThrottleMs) return null
    lastAutoSave.set(draftId, now)
  }

  return {
    id: crypto.randomUUID(),
    draftId,
    timestamp: now,
    title: parsedData.data.title,
    nodeCount: parsedData.data.content.length,
    type: options.type ?? "auto_save",
    label: options.label,
    agentSessionId: options.agentSessionId,
    agentTurnIndex: options.agentTurnIndex,
    parentSnapshotId: options.parentSnapshotId,
    data: parsedData.data,
  }
}

export class CloudSnapshotRepository implements SnapshotRepository {
  readonly retentionPolicy = CLOUD_SNAPSHOT_RETENTION
  private readonly lastAutoSave = new Map<string, number>()

  async save(draftId: string, data: DocumentSnapshotData, options: SaveDocumentSnapshotOptions = {}): Promise<string> {
    const snapshot = makeSnapshot(draftId, data, options, this.lastAutoSave, this.retentionPolicy)
    if (!snapshot) return ""
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await fetch(getApiUrl(`/api/drafts/${draftId}/snapshots`), {
          method: "POST",
          headers: apiHeaders(),
          credentials: "same-origin",
          body: JSON.stringify(snapshot),
        })
        if (response.ok) return snapshot.id
        const body = await response.json().catch(() => ({})) as { code?: unknown; error?: unknown }
        if (response.status < 500) {
          logger.warn("[document/snapshots] cloud snapshot rejected", {
            draftId,
            status: response.status,
            code: body.code,
            error: body.error,
          })
          return ""
        }
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)))
      }
      return ""
    } catch (error) {
      logger.warn(`[document/snapshots] cloud snapshot failed: ${error instanceof Error ? error.message : String(error)}`)
      return ""
    }
  }

  async load(draftId: string): Promise<DocumentVersionSnapshot[]> {
    try {
      const response = await fetch(getApiUrl(`/api/drafts/${draftId}/snapshots`), {
        headers: apiHeaders(),
        credentials: "same-origin",
      })
      if (!response.ok) throw new DocumentStorageError(`Failed to load document snapshots (${response.status})`, response)
      const data = await response.json() as { snapshots?: unknown[] }
      return sortedSnapshots((data.snapshots ?? []).flatMap((item) => {
        const decoded = decodeSnapshotEnvelope(item, draftId)
        return decoded ? [decoded] : []
      }))
    } catch (error) {
      if (error instanceof DocumentStorageError) throw error
      throw new DocumentStorageError(
        `Failed to load document snapshots: ${error instanceof Error ? error.message : String(error)}`,
        error,
      )
    }
  }
}

export class ElectronSnapshotRepository implements SnapshotRepository {
  readonly retentionPolicy = ELECTRON_SNAPSHOT_RETENTION
  private readonly lastAutoSave = new Map<string, number>()
  private readonly writes = new KeyedOperationQueue<string>()

  constructor(
    private readonly files: ElectronDocumentFilePort,
    private readonly paths: ElectronDocumentPathService,
  ) {}

  private async read(draftId: string): Promise<DocumentVersionSnapshot[]> {
    try {
      const raw = await this.files.read(this.paths.snapshotPath(draftId))
      const parsed: unknown = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      return parsed.flatMap((item) => {
        const decoded = decodeSnapshotEnvelope(item, draftId)
        return decoded ? [decoded] : []
      })
    } catch {
      return []
    }
  }

  async save(draftId: string, data: DocumentSnapshotData, options: SaveDocumentSnapshotOptions = {}): Promise<string> {
    const snapshot = makeSnapshot(draftId, data, options, this.lastAutoSave, this.retentionPolicy)
    if (!snapshot) return ""
    return this.writes.enqueue(draftId, async () => {
      try {
        const existing = await this.read(draftId)
        const snapshots = sortedSnapshots([snapshot, ...existing]).slice(0, this.retentionPolicy.maxSnapshots)
        await this.files.write(this.paths.snapshotPath(draftId), JSON.stringify(snapshots, null, 2))
        return snapshot.id
      } catch (error) {
        logger.warn(`[document/snapshots] local snapshot failed: ${error instanceof Error ? error.message : String(error)}`)
        return ""
      }
    })
  }

  async load(draftId: string): Promise<DocumentVersionSnapshot[]> {
    return sortedSnapshots(await this.read(draftId))
  }
}

