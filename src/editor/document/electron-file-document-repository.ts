import { logger } from "@/lib/client-logger"
import { DocumentStorageError, type DocumentRepository, type DraftMeta, type DraftMetaListOptions, type DraftMetadataPatch, type LoadDocumentV2Options, type LoadDocumentV2Result, type SaveDocumentV2Options } from "./document-storage-types"
import { createElectronDocumentFilePort, type ElectronDocumentFilePort } from "./electron-file-port"
import { ElectronDocumentPathService, isUnderleafDocumentPath } from "./electron-document-path"
import { KeyedOperationQueue } from "./operation-queue"
import { ElectronSnapshotRepository, type SnapshotRepository } from "./snapshot-repository"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "./schema"
import { draftMetaFromDocument } from "./draft-meta"

function parseLocalDocument(raw: string, id: string): LoadDocumentV2Result {
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return { ok: false, reason: "invalid" }
  }
  if (!body || typeof body !== "object" || (body as Record<string, unknown>).version !== 2) {
    return { ok: false, reason: "legacy-format" }
  }
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(body)
  if (!parsed.success) {
    logger.warn(`[document/repository] invalid local V2 document payload for ${id}`, {
      issues: parsed.error.issues.slice(0, 5),
    })
    return { ok: false, reason: "invalid" }
  }
  return { ok: true, document: parsed.data, cloudVersion: 1, filePath: id }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError"
}

export class ElectronFileDocumentRepository implements DocumentRepository {
  readonly snapshots: SnapshotRepository
  private readonly saves = new KeyedOperationQueue<string>()
  private readonly creates = new KeyedOperationQueue<string>()

  constructor(
    private readonly files: ElectronDocumentFilePort = createElectronDocumentFilePort(),
    private readonly paths: ElectronDocumentPathService = new ElectronDocumentPathService(files),
    snapshotRepository?: SnapshotRepository,
  ) {
    this.snapshots = snapshotRepository ?? new ElectronSnapshotRepository(files, paths)
  }

  async load(filePath: string, options: LoadDocumentV2Options = {}): Promise<LoadDocumentV2Result> {
    if (options.signal?.aborted) throw new DOMException("Document load aborted", "AbortError")
    try {
      const raw = await this.files.read(filePath)
      if (options.signal?.aborted) throw new DOMException("Document load aborted", "AbortError")
      return parseLocalDocument(raw, filePath)
    } catch (error) {
      if (isAbortError(error)) throw error
      const message = error instanceof Error ? error.message : String(error)
      if (/ENOENT|not found|no such file/i.test(message)) return { ok: false, reason: "not-found" }
      return { ok: false, reason: "network", message }
    }
  }

  async save(document: UnderleafDocument, options: SaveDocumentV2Options & { filePath?: string } = {}): Promise<{ version: number; filePath: string }> {
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(document)
    if (!parsed.success) throw new DocumentStorageError("Cannot save an invalid V2 document")
    const filePath = options.filePath ?? (isUnderleafDocumentPath(document.id) ? document.id : undefined)
    const write = (targetPath: string) => this.saves.enqueue(targetPath, async (signal) => {
      if (signal.aborted) throw new DOMException("Document save aborted", "AbortError")
      try {
        await this.files.write(targetPath, JSON.stringify(parsed.data, null, 2))
      } catch (error) {
        throw new DocumentStorageError(
          `Failed to save local document: ${error instanceof Error ? error.message : String(error)}`,
          error,
        )
      }
      return { version: 1, filePath: targetPath }
    }, { signal: options.signal })
    if (filePath) return write(filePath)

    const directory = await this.paths.documentsDirectory()
    if (directory.trim() === "") throw new DocumentStorageError("Could not determine the desktop documents directory")
    return this.creates.enqueue(directory.toLocaleLowerCase(), async (signal) => {
      if (signal.aborted) throw new DOMException("Document save aborted", "AbortError")
      return write(await this.paths.newDocumentPath(document.title))
    }, { signal: options.signal })
  }

  async listMetas(_options: DraftMetaListOptions = {}): Promise<DraftMeta[]> {
    try {
      const directory = await this.paths.documentsDirectory()
      const listed = await this.files.list(directory)
      const files = Array.isArray(listed) ? listed : []
      const concurrency = 4
      const results: Array<LoadDocumentV2Result | undefined> = new Array(files.length)
      let cursor = 0
      await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, async () => {
        while (cursor < files.length) {
          const index = cursor++
          results[index] = await this.load(files[index])
        }
      }))
      return results.flatMap((result, index): DraftMeta[] => {
        if (!result?.ok) return []
        return [draftMetaFromDocument(result.document, { id: files[index], version: result.cloudVersion, includePreviewText: false })]
      }).sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
    } catch (error) {
      logger.warn(`[document/repository] local document listing failed: ${error instanceof Error ? error.message : String(error)}`)
      return []
    }
  }

  async updateMetadata(_patch: DraftMetadataPatch): Promise<void> {
    // Native documents carry their metadata in the V2 file itself.  A sidebar
    // metadata patch is intentionally a no-op until a local index is introduced.
  }

  async deleteMany(ids: string[]): Promise<void> {
    for (const id of [...new Set(ids.filter((value) => typeof value === "string" && value.length > 0))]) {
      try {
        await this.files.delete(id)
      } catch (error) {
        throw new DocumentStorageError(
          `Failed to delete local document: ${error instanceof Error ? error.message : String(error)}`,
          error,
        )
      }
    }
  }
}
