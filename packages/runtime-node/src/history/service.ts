import { z } from "zod"
import type { DocumentRepository, OperationActor, RepositoryDocument } from "@underleaf/application-core/documents"
import type { DocumentOperationService } from "@underleaf/application-core/operations"
import { deriveDocumentChanges } from "@underleaf/application-core/operations"
import type { HistoryServicePort, HistorySnapshotSummary } from "@underleaf/application-core/runtime-workflows"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA, UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { documentRevision, digest } from "@underleaf/document-core/digest"
import { validateTargetRevisionPair, type DocumentTarget, type RevisionExpectation } from "@underleaf/contracts/agent/targets"
import { AuthService } from "../auth/service"
import { readBoundedFile, fileDigest, writeAtomicFile } from "../files/io"
import { withFileLock } from "../files/lock"
import { resolveProjectPath } from "../files/paths"
import { RuntimeError, hasErrorCode } from "../errors"

const actorSchema = z.object({ source: z.enum(["website", "cli", "mcp", "internal"]), principalId: z.string().optional(), grantId: z.string().optional() }).strict()
const snapshotSchema = z.object({ id: z.string(), draftId: z.string(), timestamp: z.number().finite().nonnegative().max(8.64e15), data: DOCUMENT_SNAPSHOT_DATA_SCHEMA, label: z.string().optional(), requestHash: z.string().optional(), actor: actorSchema.optional() }).passthrough()
type Snapshot = z.infer<typeof snapshotSchema>
const listSchema = z.object({ snapshots: z.array(snapshotSchema).max(500) })
const stateOf = (document: UnderleafDocument) => ({ content: document.content, title: document.title, publishing: document.publishing, variables: document.variables })

/** Snapshot restoration is an ordinary guarded native mutation creating a new version. */
export class HistoryService implements HistoryServicePort {
  constructor(private readonly root: string, private readonly repository: DocumentRepository, private readonly operations: DocumentOperationService, private readonly auth: AuthService) {}
  private async capture(target: DocumentTarget, signal?: AbortSignal): Promise<RepositoryDocument> {
    const value = await this.repository.read(target, undefined, signal)
    if (value.kind !== "found") throw new RuntimeError("TARGET_NOT_FOUND", "The selected document could not be read.")
    return value.snapshot
  }
  private async snapshots(target: DocumentTarget, signal?: AbortSignal): Promise<Snapshot[]> {
    if (target.kind === "cloud") return (await this.auth.request(target.profile, `/api/drafts/${encodeURIComponent(target.documentId)}/snapshots`, listSchema, { signal })).snapshots
    if (target.kind !== "local") throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Read cloud or local history for this document.")
    const file = await resolveProjectPath(this.root, target.path)
    try { return z.array(snapshotSchema).max(500).parse(JSON.parse(new TextDecoder().decode(await readBoundedFile(`${file}.versions`)))) }
    catch (error) { if (hasErrorCode(error, "ENOENT")) return []; throw new RuntimeError("STORAGE_UNAVAILABLE", "The history file could not be read.", { cause: error }) }
  }
  private async summary(snapshot: Snapshot, target: DocumentTarget): Promise<HistorySnapshotSummary> {
    return { snapshotId: snapshot.id, target, revision: await documentRevision(snapshot.data), createdAt: new Date(snapshot.timestamp).toISOString(), ...(snapshot.label ? { reason: snapshot.label } : {}), ...(snapshot.actor ? { actor: snapshot.actor } : {}) }
  }
  async list(request: Parameters<HistoryServicePort["list"]>[0], signal?: AbortSignal) {
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100) throw new RuntimeError("INVALID_INPUT", "Choose a history page size from 1 to 100.")
    const snapshots = (await this.snapshots(request.target, signal)).sort((a, b) => b.timestamp - a.timestamp || a.id.localeCompare(b.id))
    const start = request.cursor ? snapshots.findIndex(snapshot => snapshot.id === request.cursor) + 1 : 0
    if (request.cursor && start === 0) throw new RuntimeError("INVALID_INPUT", "The history cursor no longer exists. Restart the list.")
    const page = snapshots.slice(start, start + request.limit)
    const truncated = start + page.length < snapshots.length
    return { snapshots: await Promise.all(page.map(snapshot => this.summary(snapshot, request.target))), truncated, ...(truncated && page.length ? { nextCursor: page[page.length - 1].id } : {}) }
  }
  private async readFull(request: { target: DocumentTarget; snapshotId: string }, signal?: AbortSignal) {
    const snapshot = (await this.snapshots(request.target, signal)).find(value => value.id === request.snapshotId)
    if (!snapshot) throw new RuntimeError("TARGET_NOT_FOUND", "The selected history snapshot does not exist.")
    const current = await this.capture(request.target, signal)
    return { snapshot: await this.summary(snapshot, request.target), document: UNDERLEAF_DOCUMENT_SCHEMA.parse({ ...current.document, ...snapshot.data, updatedAt: new Date(snapshot.timestamp).toISOString() }) }
  }
  async read(request: Parameters<HistoryServicePort["read"]>[0], signal?: AbortSignal) {
    if (!Number.isSafeInteger(request.offset) || request.offset < 0 || !Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100 || !Number.isSafeInteger(request.maxBytes) || request.maxBytes < 1024 || request.maxBytes > 2_000_000) throw new RuntimeError("INVALID_INPUT", "Choose valid history page and byte limits.")
    const { snapshot, document } = await this.readFull(request, signal)
    const content: UnderleafDocument["content"] = []
    const result = () => ({ snapshot, documentId: document.id, revision: snapshot.revision, title: document.title, publishing: document.publishing, variables: document.variables, content, offset: request.offset, total: document.content.length, truncated: request.offset + content.length < document.content.length, ...(request.offset + content.length < document.content.length ? { nextOffset: request.offset + content.length } : {}) })
    for (const node of document.content.slice(request.offset, request.offset + request.limit)) {
      content.push(node)
      if (new TextEncoder().encode(JSON.stringify(result())).byteLength > request.maxBytes) { content.pop(); break }
    }
    if (new TextEncoder().encode(JSON.stringify(result())).byteLength > request.maxBytes) throw new RuntimeError("INVALID_INPUT", "Increase the history byte limit to read this snapshot's metadata.")
    if (content.length === 0 && request.offset < document.content.length) throw new RuntimeError("INVALID_INPUT", "This history item exceeds the byte limit. Increase maxBytes to read it.")
    return result()
  }
  private check(snapshot: RepositoryDocument, expected: RevisionExpectation) {
    const invalid = validateTargetRevisionPair(snapshot.target, expected)
    if (invalid) throw new RuntimeError("INVALID_INPUT", invalid)
    if (snapshot.target.kind === "cloud" ? expected.revision !== snapshot.revision || expected.serverVersion !== snapshot.serverVersion : expected.fileDigest !== snapshot.fileDigest) throw new RuntimeError("STALE_REVISION", "The document changed before this snapshot was requested.")
  }
  async create(request: Parameters<HistoryServicePort["create"]>[0], actor: OperationActor, signal?: AbortSignal) {
    const id = `agent-${(await digest(request.operationId)).slice(0, 40)}`
    const captured = await this.capture(request.target, signal)
    const requestHash = await digest({ documentId: captured.document.id, expectedRevision: request.expectedRevision, reason: request.reason ?? "" })
    const existing = (await this.snapshots(request.target, signal)).find(snapshot => snapshot.id === id)
    if (existing) {
      if (existing.requestHash && existing.requestHash !== requestHash) throw new RuntimeError("OPERATION_ID_REUSED", "This snapshot operation ID was used with different arguments.")
      return this.summary(existing, request.target)
    }
    this.check(captured, request.expectedRevision)
    const snapshot: Snapshot = { id, draftId: request.target.kind === "local" ? request.target.path : captured.document.id, timestamp: Date.now(), data: stateOf(captured.document), label: request.reason, requestHash, actor }
    if (request.target.kind === "cloud") {
      await this.auth.request(request.target.profile, `/api/drafts/${encodeURIComponent(request.target.documentId)}/snapshots`, z.object({ success: z.literal(true) }), { method: "POST", body: { ...snapshot, type: "manual_save", expectedRevision: request.expectedRevision, operationId: request.operationId }, signal })
    } else if (request.target.kind === "local") {
      const file = await resolveProjectPath(this.root, request.target.path)
      const recorded = await withFileLock(file, async () => {
        const versionFile = `${file}.versions`
        let previous: Uint8Array | undefined
        try { previous = await readBoundedFile(versionFile) } catch (error) { if (!hasErrorCode(error, "ENOENT")) throw error }
        const list = await this.snapshots(request.target, signal)
        const existing = list.find(value => value.id === id)
        if (existing) {
          if (existing.requestHash !== requestHash) throw new RuntimeError("OPERATION_ID_REUSED", "This snapshot operation ID was used with different arguments.")
          return existing
        }
        const current = await this.capture(request.target, signal)
        this.check(current, request.expectedRevision)
        const data = new TextEncoder().encode(JSON.stringify([snapshot, ...list].slice(0, 50), null, 2))
        // The document lock coordinates desktop/CLI snapshots with native writes.
        if (previous) await writeAtomicFile(versionFile, data, { expectedDigest: fileDigest(previous), signal })
        else await writeAtomicFile(versionFile, data, { signal })
        return snapshot
      }, { signal })
      return this.summary(recorded, request.target)
    } else throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Create a snapshot on a local or cloud document.")
    return this.summary(snapshot, request.target)
  }
  async diff(request: Parameters<HistoryServicePort["diff"]>[0], signal?: AbortSignal) {
    const from = await this.readFull({ target: request.target, snapshotId: request.fromSnapshotId }, signal)
    const to = request.toSnapshotId ? (await this.readFull({ target: request.target, snapshotId: request.toSnapshotId }, signal)).document : (await this.capture(request.target, signal)).document
    return { changes: deriveDocumentChanges(stateOf(from.document), stateOf(to)), fromRevision: await documentRevision(from.document), toRevision: await documentRevision(to) }
  }
  async restore(request: Parameters<HistoryServicePort["restore"]>[0], actor: OperationActor, signal?: AbortSignal) {
    const snapshot = await this.readFull({ target: request.target, snapshotId: request.snapshotId }, signal)
    return this.operations.apply({ apiVersion: 1, operationId: request.operationId, target: request.target, expectedRevision: request.expectedRevision, operations: [{ name: "replaceDocumentState", args: { state: stateOf(snapshot.document) } }] }, actor, signal)
  }
}
