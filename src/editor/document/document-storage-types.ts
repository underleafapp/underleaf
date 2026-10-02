import type { SnapshotRepository } from "./snapshot-repository"
import type { UnderleafDocument } from "./schema"
import type { DraftMeta } from "./draft-meta"

export {
  DRAFT_META_SCHEMA,
  deriveDraftPreviewText,
  draftMetaFromDocument,
  mapDraftMeta,
  type DraftMeta,
} from "./draft-meta"

export class DocumentStorageError extends Error {
  public readonly status?: number
  public readonly code?: string
  public readonly traceId?: string

  constructor(message: string, public readonly cause?: unknown, code?: string, traceId?: string) {
    super(message)
    this.name = "DocumentStorageError"
    const metadata = cause && typeof cause === "object" ? cause as { status?: unknown; code?: unknown; traceId?: unknown } : null
    this.status = typeof Response !== "undefined" && cause instanceof Response
      ? cause.status
      : typeof metadata?.status === "number" ? metadata.status : undefined
    this.code = code ?? (typeof metadata?.code === "string" ? metadata.code : undefined)
    this.traceId = traceId ?? (typeof metadata?.traceId === "string" ? metadata.traceId : undefined)
  }
}
export type DocumentSnapshotType = "manual_save" | "auto_save"

export type LoadDocumentV2Result =
  | { ok: true; document: UnderleafDocument; cloudVersion: number; filePath?: string; fileContent?: string }
  | { ok: false; reason: "not-found" | "legacy-format" | "invalid" }
  | { ok: false; reason: "network"; message: string }

export interface LoadDocumentV2Options {
  signal?: AbortSignal
  /** Retry transient 404s while a just-committed draft becomes readable. */
  retryNotFound?: boolean
  /** Conflict inspection must not grant permission to overwrite that native version. */
  observe?: boolean
}

export interface SaveDocumentV2Options {
  /** Native conflict resolution compares the exact version explicitly chosen by the user. */
  expectedContent?: string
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
