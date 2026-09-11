import { logger } from "@/lib/client-logger"
import { markPerformance, measurePerformance } from "@/lib/performance"
import { DocumentStorageError, type DocumentRepository, type DraftMeta, type DraftMetaListOptions, type DraftMetadataPatch, type LoadDocumentV2Options, type LoadDocumentV2Result, type SaveDocumentV2Options } from "./document-storage-types"
import { apiHeaders, fetchDocumentSave, getApiUrl } from "./cloud-document-transport"
import { KeyedOperationQueue } from "./operation-queue"
import { CloudSnapshotRepository, type SnapshotRepository } from "./snapshot-repository"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "./schema"
import { migrateDocumentToCurrent } from "./migration"
import { mapDraftMeta } from "./draft-meta"

const MAX_DOCUMENT_BODY_BYTES = 60_000

function parseCloudDocument(body: Record<string, unknown>, id: string): LoadDocumentV2Result {
  if (body.version !== 2) return { ok: false, reason: "legacy-format" }
  if (!Array.isArray(body.content)) return { ok: false, reason: "invalid" }
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(migrateDocumentToCurrent(body))
  if (!parsed.success) {
    logger.warn(`[document/repository] invalid V2 document payload for ${id}`, {
      issues: parsed.error.issues.slice(0, 5),
    })
    return { ok: false, reason: "invalid" }
  }
  return {
    ok: true,
    document: parsed.data,
    cloudVersion: typeof body._version === "number" ? body._version : 1,
  }
}

export class CloudDocumentRepository implements DocumentRepository {
  readonly snapshots: SnapshotRepository
  private readonly saves = new KeyedOperationQueue<string>()

  constructor(snapshotRepository: SnapshotRepository = new CloudSnapshotRepository()) {
    this.snapshots = snapshotRepository
  }

  async load(id: string, options: LoadDocumentV2Options = {}): Promise<LoadDocumentV2Result> {
    let lastError: unknown
    for (let attempt = 0; attempt < 5; attempt += 1) {
      if (options.signal?.aborted) throw new DOMException("Document load aborted", "AbortError")
      if (attempt > 0) await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 500 * attempt)
        options.signal?.addEventListener("abort", () => {
          clearTimeout(timer)
          reject(new DOMException("Document load aborted", "AbortError"))
        }, { once: true })
      })
      try {
        const response = await fetch(getApiUrl(`/api/drafts/${id}`), {
          headers: apiHeaders(),
          credentials: "same-origin",
          signal: options.signal,
        })
        if (response.status === 404) {
          if (options.retryNotFound && attempt < 2) {
            lastError = new DocumentStorageError("Document is not readable yet", response)
            continue
          }
          return { ok: false, reason: "not-found" }
        }
        if (!response.ok) {
          const errorBody = await response.json().catch(() => ({})) as Record<string, unknown>
          if (response.status === 415 || errorBody.code === "UNSUPPORTED_LEGACY_FORMAT") {
            return { ok: false, reason: "legacy-format" }
          }
          lastError = new DocumentStorageError(
            (errorBody.error as string) || `Failed to load document (${response.status})`,
            response,
          )
          continue
        }
        return parseCloudDocument(await response.json() as Record<string, unknown>, id)
      } catch (error) {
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
    const snapshotData = parsed.data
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
      const response = await fetchDocumentSave(getApiUrl(`/api/drafts/${document.id}`), {
        method: "PUT",
        headers: apiHeaders(),
        credentials: "same-origin",
        body,
        signal,
        ...(options.keepalive && new Blob([body]).size <= MAX_DOCUMENT_BODY_BYTES ? { keepalive: true } : {}),
      })
      if (!response.ok) {
        const errorBody = await response.json().catch(() => ({})) as Record<string, unknown>
        const code = typeof errorBody.code === "string" ? errorBody.code : undefined
        if (response.status === 409) {
          throw new DocumentStorageError(
            "This document was modified by someone else. Choose how to recover your local changes.",
            response,
            code,
          )
        }
        throw new DocumentStorageError((errorBody.error as string) || `Failed to save document (${response.status})`, response, code)
      }
      const data = await response.json().catch(() => ({})) as { version?: number }
      if (typeof data.version !== "number") {
        throw new DocumentStorageError("Server save succeeded but response was missing valid version", response)
      }
      const durationMs = saveStarted > 0 ? Math.round(performance.now() - saveStarted) : null
      markPerformance("underleaf.save-complete", { durationMs, payloadBytes, validationMs, serializationMs, nodeCount: document.content.length })
      measurePerformance("underleaf.save-duration", "underleaf.save-start", "underleaf.save-complete")
      return { version: data.version }
    }, { signal: options.signal })
  }

  async listMetas(options: DraftMetaListOptions = {}): Promise<DraftMeta[]> {
    const url = new URL(getApiUrl("/api/drafts"), typeof window !== "undefined" ? window.location.origin : undefined)
    if (options.includeTrashed) url.searchParams.set("includeTrash", "true")
    if (options.trashedOnly) url.searchParams.set("trash", "only")
    const response = await fetch(url.toString(), { headers: apiHeaders(), credentials: "same-origin" })
    if (!response.ok) return []
    const data = await response.json() as { drafts?: unknown[] }
    return (data.drafts ?? [])
      .map(mapDraftMeta)
      .filter((draft): draft is DraftMeta => draft !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
  }

  async updateMetadata({ ids, starred, trashed }: DraftMetadataPatch): Promise<void> {
    const uniqueIds = [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0))]
    if (uniqueIds.length === 0 || (starred === undefined && trashed === undefined)) return
    const response = await fetch(getApiUrl("/api/drafts/metadata"), {
      method: "PATCH",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify({ ids: uniqueIds, starred, trashed }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as Record<string, unknown>
      throw new DocumentStorageError(
        typeof body.error === "string" ? body.error : `Failed to update document metadata (${response.status})`,
        response,
      )
    }
  }

  async deleteMany(ids: string[]): Promise<void> {
    const uniqueIds = [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0))]
    if (uniqueIds.length === 0) return
    const response = await fetch(getApiUrl("/api/drafts"), {
      method: "DELETE",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify({ ids: uniqueIds }),
    })
    if (!response.ok) throw new DocumentStorageError(`Failed to delete document(s) (${response.status})`, response)
  }
}
