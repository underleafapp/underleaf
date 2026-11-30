import path from "node:path"
import { mkdir, unlink } from "node:fs/promises"
import { z } from "zod"
import type { CommitMutationOutcome, CommitMutationRequest, DocumentRepository, MutationReceipt, RepositoryReadOutcome } from "@underleaf/application-core/documents"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { OPERATION_RESULT_SCHEMA } from "@underleaf/contracts/agent/results"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { documentRevision } from "@underleaf/document-core/digest"
import { RuntimeError, checkAbort, hasErrorCode } from "../errors"
import { fileDigest, nodeAtomicFilePublishPort, readBoundedFile, writeAtomicFile, type AtomicFilePublishPort } from "../files/io"
import { withFileLock } from "../files/lock"
import { resolveProjectPath } from "../files/paths"
import { LocalOperationIdentityStore } from "./operation-identities"
import { readLocalObject, recordLocalVersion } from "../history/local-store"

const receiptSchema = z.object({
  operationId: z.string(), requestHash: z.string(), result: OPERATION_RESULT_SCHEMA,
  recordedAt: z.string(),
}).strict().refine(value => value.result.ok)
const journalSchema = z.object({
  version: z.literal(1), beforeDigest: z.string(), afterDigest: z.string(), receipt: receiptSchema,
}).strict()
type Journal = z.infer<typeof journalSchema>

function parseJson(bytes: Uint8Array): unknown {
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) }
  catch (cause) { throw new RuntimeError("DOCUMENT_INVALID", "The file is not valid UTF-8 JSON.", { cause }) }
}
const encode = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)
function receiptFrom(journal: Journal): MutationReceipt {
  if (!journal.receipt.result.ok) throw new RuntimeError("STORAGE_UNAVAILABLE", "The operation receipt is invalid.")
  return { ...journal.receipt, result: journal.receipt.result }
}

/** Portable native files and a durable, target-scoped intent journal share one lock. */
export class LocalDocumentRepository implements DocumentRepository {
  private readonly identities = new LocalOperationIdentityStore()
  constructor(
    private readonly projectRoot: string,
    private readonly filePublisher: AtomicFilePublishPort = nodeAtomicFilePublishPort,
  ) {}

  private async resolve(target: DocumentTarget, allowMissing = false): Promise<string> {
    if (target.kind !== "local") throw new RuntimeError("WRONG_TARGET", "This repository requires a local document target.")
    return resolveProjectPath(this.projectRoot, target.path, allowMissing)
  }

  private journalPath(file: string, operationId: string): string {
    const key = fileDigest(new TextEncoder().encode(operationId))
    return path.join(path.dirname(file), `.${path.basename(file)}.operations`, `${key}.json`)
  }

  async read(target: DocumentTarget, signal?: AbortSignal): Promise<RepositoryReadOutcome> {
    try {
      const file = await this.resolve(target)
      const bytes = await readBoundedFile(file, undefined, signal)
      const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(parseJson(bytes))
      if (!parsed.success) throw new RuntimeError("DOCUMENT_INVALID", "The file is not a valid native Underleaf V2 document.", { details: { issues: parsed.error.issues } })
      return { kind: "found", snapshot: { target, document: parsed.data, revision: await documentRevision(parsed.data), fileDigest: fileDigest(bytes), writable: true } }
    } catch (error) {
      if (hasErrorCode(error, "ENOENT") || (error instanceof RuntimeError && error.code === "TARGET_NOT_FOUND")) return { kind: "not-found" }
      throw error
    }
  }

  async readRevision(target: DocumentTarget, digest: string, signal?: AbortSignal) {
    checkAbort(signal)
    try { return await readLocalObject(await this.resolve(target), digest) } catch { return undefined }
  }

  private async journal(file: string, operationId: string, signal?: AbortSignal): Promise<Journal | null> {
    try {
      const value = journalSchema.safeParse(parseJson(await readBoundedFile(this.journalPath(file, operationId), undefined, signal)))
      if (!value.success) throw new RuntimeError("STORAGE_UNAVAILABLE", "The document's operation journal is damaged. Preserve it before attempting recovery.")
      return value.data
    } catch (error) { if (hasErrorCode(error, "ENOENT")) return null; throw error }
  }

  private async recover(file: string, journal: Journal, signal?: AbortSignal): Promise<MutationReceipt | null> {
    if (journal.receipt.result.ok && journal.receipt.result.writeKnown) return receiptFrom(journal)
    const actual = fileDigest(await readBoundedFile(file, undefined, signal))
    if (actual === journal.beforeDigest) return null
    if (actual !== journal.afterDigest) throw new RuntimeError("COMMIT_UNKNOWN", "The document changed while an operation was recovering. Read it and inspect the operation before retrying.")
    if (!journal.receipt.result.ok) throw new RuntimeError("STORAGE_UNAVAILABLE", "Invalid intended operation result.")
    const recovered: Journal = { ...journal, receipt: { ...journal.receipt, result: { ...journal.receipt.result, persisted: true, writeKnown: true, fileDigest: actual } } }
    await writeAtomicFile(this.journalPath(file, recovered.receipt.operationId), encode(recovered), { overwrite: true, signal })
    return receiptFrom(recovered)
  }

  /** History is best effort: the write already committed, so a failure here never fails it. */
  private async recordVersion(file: string, request: CommitMutationRequest, bytes: Uint8Array, previousBytes: Uint8Array): Promise<void> {
    try {
      await recordLocalVersion(file, {
        bytes,
        previous: { bytes: previousBytes, fileDigest: fileDigest(previousBytes) },
        author: request.actor.source === "website" ? { type: "person" } : { type: "agent", name: request.actor.source === "mcp" ? "Agent (MCP)" : "Agent (CLI)" },
        summary: request.summary ?? "Edited",
        operationId: request.operationId,
      })
    } catch { /* history must never turn a committed write into a failure */ }
  }

  async findMutationReceipt(target: DocumentTarget, operationId: string, signal?: AbortSignal): Promise<MutationReceipt | null> {
    const file = await this.resolve(target, true)
    return withFileLock(file, async () => {
      const journal = await this.journal(file, operationId, signal)
      return journal ? this.recover(file, journal, signal) : null
    }, { signal })
  }

  async commitMutation(request: CommitMutationRequest, signal?: AbortSignal): Promise<CommitMutationOutcome> {
    const file = await this.resolve(request.target)
    return withFileLock(file, async () => {
      const previous = await this.journal(file, request.operationId, signal)
      if (previous) {
        if (previous.receipt.requestHash !== request.requestHash) return { kind: "operation-id-reused" }
      }
      try { await this.identities.bind(file, request.operationId, "document", request.requestHash, signal) }
      catch (error) {
        if (error instanceof RuntimeError && error.code === "OPERATION_ID_REUSED") return { kind: "operation-id-reused" }
        throw error
      }
      if (previous) {
        const receipt = await this.recover(file, previous, signal)
        if (receipt) return { kind: "committed", receipt }
      }
      const current = await this.read(request.target, signal)
      if (current.kind !== "found") throw new RuntimeError("TARGET_NOT_FOUND", "The local document no longer exists.")
      if (request.expectedRevision.fileDigest !== current.snapshot.fileDigest || (request.expectedRevision.revision && request.expectedRevision.revision !== current.snapshot.revision)) {
        return { kind: "conflict", currentRevision: current.snapshot.revision }
      }
      const document = UNDERLEAF_DOCUMENT_SCHEMA.parse(request.document)
      const bytes = encode(document)
      if (!current.snapshot.fileDigest) throw new RuntimeError("STORAGE_UNAVAILABLE", "The local repository did not provide a file digest.")
      const intended: Journal = { version: 1, beforeDigest: current.snapshot.fileDigest, afterDigest: fileDigest(bytes), receipt: {
        operationId: request.operationId, requestHash: request.requestHash, recordedAt: new Date().toISOString(),
        result: { ...request.preparedResult, fileDigest: fileDigest(bytes) },
      } }
      const journalFile = this.journalPath(file, request.operationId)
      await mkdir(path.dirname(journalFile), { recursive: true, mode: 0o700 })
      await writeAtomicFile(journalFile, encode(intended), { overwrite: true, signal })
      checkAbort(signal)
      const previousBytes = request.applied ? await readBoundedFile(file, undefined, signal) : undefined
      try {
        await this.filePublisher.publishFileUnderLock(file, bytes, { expectedDigest: current.snapshot.fileDigest, signal })
        const committed: Journal = { ...intended, receipt: { ...intended.receipt, result: { ...request.preparedResult, persisted: true, writeKnown: true, fileDigest: intended.afterDigest } } }
        await writeAtomicFile(journalFile, encode(committed), { overwrite: true })
        if (previousBytes) await this.recordVersion(file, request, bytes, previousBytes)
        return { kind: "committed", receipt: receiptFrom(committed) }
      } catch (error) {
        if (error instanceof RuntimeError && error.code === "STALE_REVISION") {
          // The guarded publish explicitly proved that this intended write did
          // not replace the document. Remove its pending intent so receipt
          // recovery cannot mistake an unrelated later file state for an
          // ambiguous commit of this operation.
          try { await unlink(journalFile) }
          catch (cause) {
            if (!hasErrorCode(cause, "ENOENT")) {
              throw new RuntimeError("STORAGE_UNAVAILABLE", "The stale write did not commit, but its recovery intent could not be cleared.", {
                cause,
                details: { operationId: request.operationId },
              })
            }
          }
          const latest = await this.read(request.target)
          return { kind: "conflict", currentRevision: latest.kind === "found" ? latest.snapshot.revision : "unknown" }
        }
        // A durable intent exists. Retrying this operation ID can establish the outcome.
        return { kind: "unknown" }
      }
    }, { signal })
  }
}
