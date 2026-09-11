import type { SnapshotRepository } from "./snapshot-repository"
import type { UnderleafDocument } from "./schema"

export class DocumentStorageError extends Error {
  public readonly status?: number
  public readonly code?: string

  constructor(message: string, public readonly cause?: unknown, code?: string) {
    super(message)
    this.name = "DocumentStorageError"
    this.status = typeof Response !== "undefined" && cause instanceof Response ? cause.status : undefined
    this.code = code
  }
}

export type DocumentSnapshotType = "manual_save" | "auto_save"

export type LoadDocumentV2Result =
  | { ok: true; document: UnderleafDocument; cloudVersion: number; filePath?: string }
  | { ok: false; reason: "not-found" | "legacy-format" | "invalid" }
  | { ok: false; reason: "network"; message: string }

export interface LoadDocumentV2Options {
  signal?: AbortSignal
  /** Retry transient 404s while a just-committed draft becomes readable. */
  retryNotFound?: boolean
}

export interface SaveDocumentV2Options {
  /** Last known server-side draft version; a mismatch surfaces a 409 conflict. */
  clientVersion?: number
  /** Lazy version resolver evaluated when the save is dequeued. */
  getClientVersion?: () => number | undefined
  /** Keep-alive fetch for page-hide saves; only works on small bodies. */
  keepalive?: boolean
  /** A stable operation id makes network retries safe and replayable. */
  mutationId?: string
  signal?: AbortSignal
}

export interface DraftMeta {
  id: string
  title: string
  updatedAt: number
  nodeCount: number
  version?: number
  starred?: boolean
  trashed?: boolean
  starredAt?: number | null
  trashedAt?: number | null
  /** Legacy/local aliases retained for native desktop metadata. */
  isPinned?: boolean
  isTrashed?: boolean
  deletedAt?: number
}

export interface DraftMetaListOptions {
  includeTrashed?: boolean
  trashedOnly?: boolean
}

export interface DraftMetadataPatch {
  ids: string[]
  starred?: boolean
  trashed?: boolean
}

export interface DocumentRepository {
  readonly snapshots: SnapshotRepository
  load(id: string, options?: LoadDocumentV2Options): Promise<LoadDocumentV2Result>
  save(document: UnderleafDocument, options?: SaveDocumentV2Options & { filePath?: string }): Promise<{ version: number; filePath?: string }>
  listMetas(options?: DraftMetaListOptions): Promise<DraftMeta[]>
  updateMetadata(patch: DraftMetadataPatch): Promise<void>
  deleteMany(ids: string[]): Promise<void>
}

