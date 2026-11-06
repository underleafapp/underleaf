import { logger } from "@/lib/client-logger"
import { markPerformance, measurePerformance } from "@/lib/performance"
import { DocumentStorageError, type DocumentRepository, type DraftMeta, type DraftMetaListOptions, type DraftMetadataPatch, type LoadDocumentV2Options, type LoadDocumentV2Result, type SaveDocumentV2Options } from "./document-storage-types"
import { ApiError } from "@/lib/api-client"
import { draftApiClient, waitForDraftRetry, type DraftApiClient } from "@/lib/draft-api-client"
import { KeyedOperationQueue } from "./operation-queue"
import { CloudSnapshotRepository, type SnapshotRepository } from "./snapshot-repository"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "./schema"
import { mapDraftMeta } from "./draft-meta"
import { detachDocumentData } from "@underleaf/contracts/document-integrity"

const MAX_DOCUMENT_BODY_BYTES = 60_000

/** A shared document's response says the caller's role; an owner's does not. */
function accessRole(value: unknown): "owner" | "editor" | "viewer" {
  const role = value && typeof value === "object" ? (value as { role?: unknown }).role : undefined
  return role === "editor" || role === "viewer" ? role : "owner"
}

function parseCloudDocument(body: Record<string, unknown>, id: string): LoadDocumentV2Result {
  if (body.version !== 2) return { ok: false, reason: "legacy-format" }
  if (!Array.isArray(body.content)) return { ok: false, reason: "invalid" }
  // The storage boundary accepts only the canonical persisted shape. Legacy
  // rewrites belong in an explicit offline migration tool, never in a read.
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(body)
  if (!parsed.success || parsed.data.id !== id) {
    logger.warn(`[document/repository] invalid V2 document payload for ${id}`, {
      issues: parsed.success ? ["Document identity mismatch"] : parsed.error.issues.slice(0, 5),
    })
    return { ok: false, reason: "invalid" }
  }
  return {
    ok: true,
    document: parsed.data,
    cloudVersion: typeof body._version === "number" ? body._version : 1,
    role: accessRole(body._access),
  }
}

export class CloudDocumentRepository implements DocumentRepository {
  readonly snapshots: SnapshotRepository
  private readonly saves = new KeyedOperationQueue<string>()

  constructor(
    snapshotRepository: SnapshotRepository = new CloudSnapshotRepository(),
    private readonly api: DraftApiClient = draftApiClient,
  ) {
    this.snapshots = snapshotRepository
  }

  async load(id: string, options: LoadDocumentV2Options = {}): Promise<LoadDocumentV2Result> {
    let lastError: unknown
    for (let attempt = 0; attempt < 5; attempt += 1) {
      if (options.signal?.aborted) throw new DOMException("Document load aborted", "AbortError")
      if (attempt > 0) await waitForDraftRetry(500 * attempt, options.signal)
      try {
        const body = await this.api.load(id, { signal: options.signal })
        return parseCloudDocument(body, id)
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          if (options.retryNotFound && attempt < 2) {
            lastError = new DocumentStorageError("Document is not readable yet", error)
            continue
          }
          return { ok: false, reason: "not-found" }
        }
        if (error instanceof ApiError && (error.status === 415 || error.code === "UNSUPPORTED_LEGACY_FORMAT")) {
          return { ok: false, reason: "legacy-format" }
        }
        if (error instanceof ApiError && error.code === "CORRUPT_DOCUMENT") return { ok: false, reason: "invalid" }
        lastError = error
      }
    }
    return {
      ok: false,
      reason: "network",
      message: lastError instanceof Error ? lastError.message : "Failed to load document",
    }
  }

  async save(document: UnderleafDocument, options: SaveDocumentV2Options = {}): Promise<{ version: number }> {
    const validationStarted = typeof performance !== "undefined" ? performance.now() : 0
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(document)
    const validationMs = validationStarted > 0 ? Math.round(performance.now() - validationStarted) : null
    if (!parsed.success) throw new DocumentStorageError("Cannot save an invalid V2 document")

    // Capture a detached value before entering the queue.  Plate can mutate
    // the source object while an older save is in flight.
    const snapshotData = detachDocumentData(parsed.data)
    const mutationId = options.mutationId ?? crypto.randomUUID()
    return this.saves.enqueue(document.id, async (signal) => {
      if (signal.aborted) throw new DOMException("Document save aborted", "AbortError")
      const serializationStarted = typeof performance !== "undefined" ? performance.now() : 0
      const clientVersion = options.getClientVersion ? options.getClientVersion() : options.clientVersion
      const body = JSON.stringify({ ...snapshotData, clientVersion, mutationId })
      const serializationMs = serializationStarted > 0 ? Math.round(performance.now() - serializationStarted) : null
      const payloadBytes = new TextEncoder().encode(body).byteLength
      markPerformance("underleaf.save-start", { payloadBytes, validationMs, serializationMs, nodeCount: document.content.length })
      const saveStarted = typeof performance !== "undefined" ? performance.now() : 0
      let data: { version: number }
      try {
        data = await this.api.save(document.id, { ...snapshotData, clientVersion, mutationId }, {
          signal,
          keepalive: options.keepalive && new Blob([body]).size <= MAX_DOCUMENT_BODY_BYTES,
        })
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          throw new DocumentStorageError(
            "This document was modified by someone else. Choose how to recover your local changes.",
            error,
            error.code,
            error.traceId,
          )
        }
        if (error instanceof ApiError) {
          throw new DocumentStorageError(error.message, error, error.code, error.traceId)
        }
        throw error
      }
      const durationMs = saveStarted > 0 ? Math.round(performance.now() - saveStarted) : null
      markPerformance("underleaf.save-complete", { durationMs, payloadBytes, validationMs, serializationMs, nodeCount: document.content.length })
      measurePerformance("underleaf.save-duration", "underleaf.save-start", "underleaf.save-complete")
      return { version: data.version }
    }, { signal: options.signal })
  }

  async listMetas(options: DraftMetaListOptions = {}): Promise<DraftMeta[]> {
    const data = await this.api.list(options)
    return (data.drafts ?? [])
      .map(mapDraftMeta)
      .filter((draft): draft is DraftMeta => draft !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
  }

  async updateMetadata({ ids, starred, trashed }: DraftMetadataPatch): Promise<void> {
    const uniqueIds = [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0))]
    if (uniqueIds.length === 0 || (starred === undefined && trashed === undefined)) return
    try {
      await this.api.updateMetadata({ ids: uniqueIds, starred, trashed })
    } catch (error) {
      if (error instanceof ApiError) throw new DocumentStorageError(error.message, error, error.code, error.traceId)
      throw error
    }
  }

  async deleteMany(ids: string[]): Promise<void> {
    const uniqueIds = [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0))]
    if (uniqueIds.length === 0) return
    try {
      await this.api.deleteMany(uniqueIds)
    } catch (error) {
      if (error instanceof ApiError) throw new DocumentStorageError(error.message, error, error.code, error.traceId)
      throw error
    }
  }
}
