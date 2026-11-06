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
import { listLocalVersions, readLocalVersion, type LocalVersionEntry } from "./local-store"

const actorSchema = z.object({ source: z.enum(["website", "cli", "mcp", "internal"]), principalId: z.string().optional(), grantId: z.string().optional() }).strict()
const snapshotSchema = z.object({ id: z.string(), draftId: z.string(), timestamp: z.number().finite().nonnegative().max(8.64e15), data: DOCUMENT_SNAPSHOT_DATA_SCHEMA, label: z.string().optional(), requestHash: z.string().optional(), actor: actorSchema.optional() }).passthrough()
type Snapshot = z.infer<typeof snapshotSchema>
const listSchema = z.object({ snapshots: z.array(snapshotSchema).max(500) })
const authorSchema = z.object({ type: z.enum(["user", "agent", "unknown"]), name: z.string().optional(), grantId: z.string().optional() }).passthrough()
const cloudVersionSchema = z.object({ version: z.number().int().positive(), createdAt: z.number(), actor: authorSchema, summary: z.string(), fromVersion: z.number().int().positive(), versionCount: z.number().int().positive() }).passthrough()
const cloudVersionListSchema = z.object({ currentVersion: z.number().int().nonnegative(), versions: z.array(cloudVersionSchema).max(100), nextCursor: z.string().optional() })
const cloudVersionReadSchema = cloudVersionSchema.extend({ document: UNDERLEAF_DOCUMENT_SCHEMA })
type CloudVersion = z.infer<typeof cloudVersionSchema>
const stateOf = (document: UnderleafDocument) => ({ content: document.content, title: document.title, publishing: document.publishing, variables: document.variables })

/** `v12` names saved version 12; anything else names a checkpoint. */
const VERSION_ID = /^v(\d{1,15})$/
export const versionId = (version: number) => `v${version}`
const parseVersionId = (id: string) => { const match = VERSION_ID.exec(id); return match ? Number(match[1]) : null }

/**
 * Every save is a version: local files keep theirs beside the file, cloud
 * documents read the server's immutable commit log. Named checkpoints are the
 * older snapshot list. Restoring is an ordinary guarded write, so it is itself
 * a new version that can be undone.
 */
export class HistoryService implements HistoryServicePort {
  constructor(private readonly root: string, private readonly repository: DocumentRepository, private readonly operations: DocumentOperationService, private readonly auth: AuthService) {}

  private async capture(target: DocumentTarget, signal?: AbortSignal): Promise<RepositoryDocument> {
    const value = await this.repository.read(target, undefined, signal)
    if (value.kind !== "found") throw new RuntimeError("TARGET_NOT_FOUND", "The selected document could not be read.")
    return value.snapshot
  }
  private async file(target: DocumentTarget) {
    if (target.kind !== "local") throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Read cloud or local history for this document.")
    return resolveProjectPath(this.root, target.path)
  }
  private draftRoute(target: Extract<DocumentTarget, { kind: "cloud" }>, suffix: string) {
    return `/api/drafts/${encodeURIComponent(target.documentId)}/${suffix}`
  }

  private async checkpoints(target: DocumentTarget, signal?: AbortSignal): Promise<Snapshot[]> {
    if (target.kind === "cloud") return (await this.auth.request(target.profile, this.draftRoute(target, "snapshots"), listSchema, { signal })).snapshots
    const file = await this.file(target)
    try { return z.array(snapshotSchema).max(500).parse(JSON.parse(new TextDecoder().decode(await readBoundedFile(`${file}.versions`)))) }
    catch (error) { if (hasErrorCode(error, "ENOENT")) return []; throw new RuntimeError("STORAGE_UNAVAILABLE", "The history file could not be read.", { cause: error }) }
  }

  private async checkpointSummary(snapshot: Snapshot, target: DocumentTarget): Promise<HistorySnapshotSummary> {
    return { snapshotId: snapshot.id, kind: "checkpoint", target, revision: await documentRevision(snapshot.data), createdAt: new Date(snapshot.timestamp).toISOString(), ...(snapshot.label ? { reason: snapshot.label } : {}), ...(snapshot.actor ? { actor: snapshot.actor } : {}) }
  }
  private localSummary(entry: LocalVersionEntry, target: DocumentTarget, currentDigest: string | undefined): HistorySnapshotSummary {
    return { snapshotId: versionId(entry.version), kind: "version", version: entry.version, target, createdAt: entry.createdAt, reason: entry.label ?? entry.summary, author: entry.author, versionCount: 1, ...(entry.fileDigest === currentDigest ? { current: true } : {}) }
  }
  private cloudSummary(entry: CloudVersion, target: DocumentTarget, currentVersion: number): HistorySnapshotSummary {
    const author = { type: entry.actor.type === "user" ? "person" as const : entry.actor.type, ...(entry.actor.name ? { name: entry.actor.name } : {}) }
    return { snapshotId: versionId(entry.version), kind: "version", version: entry.version, target, createdAt: new Date(entry.createdAt).toISOString(), reason: entry.summary, author, versionCount: entry.versionCount, ...(entry.version === currentVersion ? { current: true } : {}) }
  }

  /** One page of versions, newest first, with checkpoints placed in time order. */
  private async page(target: DocumentTarget, cursor: string | undefined, limit: number, signal?: AbortSignal) {
    const checkpoints = await this.checkpoints(target, signal)
    if (target.kind === "cloud") {
      const query = new URLSearchParams({ limit: String(limit), ...(cursor ? { before: cursor } : {}) })
      const page = await this.auth.request(target.profile, `${this.draftRoute(target, "versions")}?${query}`, cloudVersionListSchema, { signal })
      const versions = page.versions.map(entry => this.cloudSummary(entry, target, page.currentVersion))
      const newest = cursor ? Date.parse(versions[0]?.createdAt ?? "") : Number.POSITIVE_INFINITY
      const oldest = page.nextCursor ? Date.parse(versions[versions.length - 1]?.createdAt ?? "") : Number.NEGATIVE_INFINITY
      const marks = await Promise.all(checkpoints.filter(value => value.timestamp <= newest && value.timestamp > oldest).map(value => this.checkpointSummary(value, target)))
      return { items: sortByTime([...versions, ...marks]), nextCursor: page.nextCursor }
    }
    const file = await this.file(target)
    let currentDigest: string | undefined
    try { currentDigest = fileDigest(await readBoundedFile(file, undefined, signal)) } catch { currentDigest = undefined }
    const versions = (await listLocalVersions(file)).map(entry => this.localSummary(entry, target, currentDigest))
    const marks = await Promise.all(checkpoints.map(value => this.checkpointSummary(value, target)))
    const all = sortByTime([...versions, ...marks])
    const start = cursor ? all.findIndex(item => item.snapshotId === cursor) + 1 : 0
    if (cursor && start === 0) throw new RuntimeError("INVALID_INPUT", "The history cursor no longer exists. Restart the list.")
    const items = all.slice(start, start + limit)
    return { items, nextCursor: start + items.length < all.length && items.length ? items[items.length - 1].snapshotId : undefined }
  }

  async list(request: Parameters<HistoryServicePort["list"]>[0], signal?: AbortSignal) {
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100) throw new RuntimeError("INVALID_INPUT", "Choose a history page size from 1 to 100.")
    const { items, nextCursor } = await this.page(request.target, request.cursor, request.limit, signal)
    return { snapshots: items, truncated: Boolean(nextCursor), ...(nextCursor ? { nextCursor } : {}) }
  }

  private async readFull(request: { target: DocumentTarget; snapshotId: string }, signal?: AbortSignal): Promise<{ snapshot: HistorySnapshotSummary; document: UnderleafDocument }> {
    const version = parseVersionId(request.snapshotId)
    if (version !== null) {
      if (request.target.kind === "cloud") {
        const read = await this.auth.request(request.target.profile, this.draftRoute(request.target, `versions/${version}`), cloudVersionReadSchema, { signal })
        return { snapshot: { ...this.cloudSummary(read, request.target, -1), revision: await documentRevision(read.document) }, document: read.document }
      }
      const { entry, document } = await readLocalVersion(await this.file(request.target), version)
      return { snapshot: { ...this.localSummary(entry, request.target, undefined), revision: await documentRevision(document) }, document }
    }
    const snapshot = (await this.checkpoints(request.target, signal)).find(value => value.id === request.snapshotId)
    if (!snapshot) throw new RuntimeError("TARGET_NOT_FOUND", "The selected history snapshot does not exist.")
    const current = await this.capture(request.target, signal)
    return { snapshot: await this.checkpointSummary(snapshot, request.target), document: UNDERLEAF_DOCUMENT_SCHEMA.parse({ ...current.document, ...snapshot.data, updatedAt: new Date(snapshot.timestamp).toISOString() }) }
  }

  async read(request: Parameters<HistoryServicePort["read"]>[0], signal?: AbortSignal) {
    if (!Number.isSafeInteger(request.offset) || request.offset < 0 || !Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100 || !Number.isSafeInteger(request.maxBytes) || request.maxBytes < 1024 || request.maxBytes > 2_000_000) throw new RuntimeError("INVALID_INPUT", "Choose valid history page and byte limits.")
    const { snapshot, document } = await this.readFull(request, signal)
    const revision = snapshot.revision ?? await documentRevision(document)
    const content: UnderleafDocument["content"] = []
    const result = () => ({ snapshot, documentId: document.id, revision, title: document.title, publishing: document.publishing, variables: document.variables, content, offset: request.offset, total: document.content.length, truncated: request.offset + content.length < document.content.length, ...(request.offset + content.length < document.content.length ? { nextOffset: request.offset + content.length } : {}) })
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

  /** Name the current state as a checkpoint. */
  async create(request: Parameters<HistoryServicePort["create"]>[0], actor: OperationActor, signal?: AbortSignal) {
    const id = `agent-${(await digest(request.operationId)).slice(0, 40)}`
    const captured = await this.capture(request.target, signal)
    const requestHash = await digest({ documentId: captured.document.id, expectedRevision: request.expectedRevision, reason: request.reason ?? "" })
    const existing = (await this.checkpoints(request.target, signal)).find(snapshot => snapshot.id === id)
    if (existing) {
      if (existing.requestHash && existing.requestHash !== requestHash) throw new RuntimeError("OPERATION_ID_REUSED", "This snapshot operation ID was used with different arguments.")
      return this.checkpointSummary(existing, request.target)
    }
    this.check(captured, request.expectedRevision)
    const snapshot: Snapshot = { id, draftId: request.target.kind === "local" ? request.target.path : captured.document.id, timestamp: Date.now(), data: stateOf(captured.document), label: request.reason, requestHash, actor }
    if (request.target.kind === "cloud") {
      await this.auth.request(request.target.profile, this.draftRoute(request.target, "snapshots"), z.object({ success: z.literal(true) }), { method: "POST", body: { ...snapshot, type: "manual_save", expectedRevision: request.expectedRevision, operationId: request.operationId }, signal })
    } else if (request.target.kind === "local") {
      const file = await this.file(request.target)
      const recorded = await withFileLock(file, async () => {
        const versionFile = `${file}.versions`
        let previous: Uint8Array | undefined
        try { previous = await readBoundedFile(versionFile) } catch (error) { if (!hasErrorCode(error, "ENOENT")) throw error }
        const list = await this.checkpoints(request.target, signal)
        const existing = list.find(value => value.id === id)
        if (existing) {
          if (existing.requestHash !== requestHash) throw new RuntimeError("OPERATION_ID_REUSED", "This snapshot operation ID was used with different arguments.")
          return existing
        }
        const current = await this.capture(request.target, signal)
        this.check(current, request.expectedRevision)
        const data = new TextEncoder().encode(JSON.stringify([snapshot, ...list].slice(0, 50), null, 2))
        // The document lock coordinates CLI snapshots with native writes.
        if (previous) await writeAtomicFile(versionFile, data, { expectedDigest: fileDigest(previous), signal })
        else await writeAtomicFile(versionFile, data, { signal })
        return snapshot
      }, { signal })
      return this.checkpointSummary(recorded, request.target)
    } else throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Create a snapshot on a local or cloud document.")
    return this.checkpointSummary(snapshot, request.target)
  }

  async diff(request: Parameters<HistoryServicePort["diff"]>[0], signal?: AbortSignal) {
    const from = await this.readFull({ target: request.target, snapshotId: request.fromSnapshotId }, signal)
    const to = request.toSnapshotId ? (await this.readFull({ target: request.target, snapshotId: request.toSnapshotId }, signal)).document : (await this.capture(request.target, signal)).document
    return { changes: deriveDocumentChanges(stateOf(from.document), stateOf(to)), fromRevision: await documentRevision(from.document), toRevision: await documentRevision(to) }
  }

  async restore(request: Parameters<HistoryServicePort["restore"]>[0], actor: OperationActor, signal?: AbortSignal) {
    const { snapshot, document } = await this.readFull({ target: request.target, snapshotId: request.snapshotId }, signal)
    const reason = snapshot.kind === "version" ? `Restored version ${snapshot.version}` : `Restored checkpoint${snapshot.reason ? ` "${snapshot.reason.slice(0, 120)}"` : ""}`
    return this.operations.apply({ apiVersion: 1, operationId: request.operationId, target: request.target, expectedRevision: request.expectedRevision, reason, operations: [{ name: "replaceDocumentState", args: { state: stateOf(document) } }] }, actor, signal)
  }

  async undo(request: Parameters<HistoryServicePort["undo"]>[0], actor: OperationActor, signal?: AbortSignal) {
    const steps = request.steps ?? 1
    if (!Number.isSafeInteger(steps) || steps < 1 || steps > 50) throw new RuntimeError("INVALID_INPUT", "Undo between 1 and 50 steps.")
    const versions: HistorySnapshotSummary[] = []
    let cursor: string | undefined
    // The newest version is usually the current state; skip it, then step back.
    do {
      const page = await this.page(request.target, cursor, 100, signal)
      versions.push(...page.items.filter(item => item.kind === "version"))
      cursor = page.nextCursor
    } while (cursor && versions.length <= steps + 1)
    let earlier = versions[0]?.current ? versions.slice(1) : versions
    // Undoing again after an undo keeps walking back instead of redoing.
    const restoredFrom = versions[0]?.current ? /^Restored version (\d+)$/.exec(versions[0].reason ?? "") : null
    if (restoredFrom) earlier = earlier.filter(item => (item.version ?? 0) < Number(restoredFrom[1]))
    const chosen = earlier[steps - 1]
    if (!chosen) throw new RuntimeError("TARGET_NOT_FOUND", earlier.length ? `Only ${earlier.length} earlier version(s) exist.` : "There is no earlier version to go back to.")
    const result = await this.restore({ target: request.target, snapshotId: chosen.snapshotId, expectedRevision: request.expectedRevision, operationId: request.operationId }, actor, signal)
    return { ...result, ...(result.ok ? { restoredSnapshotId: chosen.snapshotId } : {}) }
  }
}

function sortByTime(items: HistorySnapshotSummary[]): HistorySnapshotSummary[] {
  return items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || (b.version ?? 0) - (a.version ?? 0) || a.snapshotId.localeCompare(b.snapshotId))
}
