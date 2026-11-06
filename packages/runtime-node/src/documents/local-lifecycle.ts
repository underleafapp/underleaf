import path from "node:path"
import type { Dirent } from "node:fs"
import { mkdir, readdir, unlink } from "node:fs/promises"
import { z } from "zod"
import type { DocumentLifecyclePort, DocumentListRequest, DocumentListResult, MutationReceipt, OperationActor, OperationSuccessResult } from "@underleaf/application-core/documents"
import { createDocumentOperationService } from "@underleaf/application-core/operations"
import { DOCUMENT_TARGET_SCHEMA, type DocumentTarget } from "@underleaf/contracts/agent/targets"
import { OPERATION_RESULT_SCHEMA } from "@underleaf/contracts/agent/results"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { digest, documentRevision } from "@underleaf/document-core/digest"
import { readBoundedFile, fileDigest, publishFileUnderLock, writeAtomicFile } from "../files/io"
import { withFileLock } from "../files/lock"
import { resolveProjectPath } from "../files/paths"
import { RuntimeError, checkAbort, hasErrorCode } from "../errors"
import { LocalDocumentRepository } from "./local-repository"
import { LocalOperationIdentityStore } from "./operation-identities"
import { prepareLocalBlankDocument } from "./blank-creation"

const flagsSchema = z.object({ starred: z.boolean(), trashed: z.boolean() }).strict()
const receiptSchema = z.object({ requestHash: z.string(), target: DOCUMENT_TARGET_SCHEMA, revision: z.string(), serverVersion: z.number().optional(), result: OPERATION_RESULT_SCHEMA.optional(), recordedAt: z.string().datetime().optional() }).strict()
const intentSchema = z.object({ operationId: z.string().min(1).optional(), requestHash: z.string(), beforeDigest: z.string().nullable(), afterDigest: z.string(), flags: flagsSchema.optional(), receipt: receiptSchema, deleted: z.boolean().default(false), committed: z.boolean().default(false) }).strict()
const cursorSchema = z.object({ version: z.literal(1), scopeDigest: z.string().regex(/^[a-f0-9]{64}$/), lastName: z.string().min(1).max(255) }).strict()
const emptyFlags = { starred: false, trashed: false }
const MAX_LOCAL_LIST_SCAN = 10_000
type TargetRequest = Parameters<DocumentLifecyclePort["trash"]>[0]
const bytes = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)

function encodeCursor(value: z.infer<typeof cursorSchema>): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url")
}

function decodeCursor(value: string, scopeDigest: string): string {
  try {
    if (value.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid cursor encoding")
    const decoded = Buffer.from(value, "base64url")
    if (decoded.toString("base64url") !== value) throw new Error("Non-canonical cursor encoding")
    const cursor = cursorSchema.parse(JSON.parse(decoded.toString("utf8")) as unknown)
    if (cursor.scopeDigest !== scopeDigest) throw new Error("Cursor scope mismatch")
    return cursor.lastName
  } catch (cause) {
    throw new RuntimeError("INVALID_INPUT", "The local document cursor is invalid or belongs to a different query.", { cause })
  }
}

/** Lifecycle state is stored beside portable V2 files; flags never enter document content. */
export class LocalLifecycle implements DocumentLifecyclePort {
  private readonly repository: LocalDocumentRepository
  private readonly identities = new LocalOperationIdentityStore()
  constructor(private readonly root: string) { this.repository = new LocalDocumentRepository(root) }
  private async file(target: DocumentTarget, missing = false): Promise<string> {
    if (target.kind !== "local") throw new RuntimeError("WRONG_TARGET", "Choose a local document.")
    return resolveProjectPath(this.root, target.path, missing)
  }
  private intentFile(file: string, operationId: string) { return path.join(path.dirname(file), `.${path.basename(file)}.lifecycle`, `${fileDigest(new TextEncoder().encode(operationId))}.json`) }
  private flagsFile(file: string) { return path.join(path.dirname(file), `.${path.basename(file)}.state.json`) }
  private async flags(file: string) {
    try { return flagsSchema.parse(JSON.parse(new TextDecoder().decode(await readBoundedFile(this.flagsFile(file), 1000)))) }
    catch (error) { if (hasErrorCode(error, "ENOENT")) return { ...emptyFlags }; throw new RuntimeError("STORAGE_UNAVAILABLE", "Local document state could not be read.", { cause: error }) }
  }
  private async readIntent(intentPath: string): Promise<z.infer<typeof intentSchema> | null> {
    let value: unknown
    try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedFile(intentPath, 1_000_000))) }
    catch (error) {
      if (hasErrorCode(error, "ENOENT")) return null
      throw new RuntimeError("STORAGE_UNAVAILABLE", "A local lifecycle journal could not be read. Preserve it before retrying.", { cause: error })
    }
    const parsed = intentSchema.safeParse(value)
    if (!parsed.success) throw new RuntimeError("STORAGE_UNAVAILABLE", "A local lifecycle journal is invalid. Preserve it before retrying.", { details: { issues: parsed.error.issues } })
    return parsed.data
  }
  private async recovered(file: string, operationId: string, requestHash: string) {
    const intent = await this.readIntent(this.intentFile(file, operationId))
    if (!intent) return null
    if (intent.operationId !== undefined && intent.operationId !== operationId) throw new RuntimeError("STORAGE_UNAVAILABLE", "The lifecycle journal is stored under the wrong operation ID.")
    if (intent.requestHash !== requestHash) throw new RuntimeError("OPERATION_ID_REUSED", "This operation ID was already used with different arguments.")
    if (intent.committed) return intent.receipt
    try {
      const actual = fileDigest(await readBoundedFile(file))
      if (actual === intent.beforeDigest) return null
      if (intent.deleted || actual !== intent.afterDigest) throw new RuntimeError("COMMIT_UNKNOWN", "An interrupted lifecycle operation needs recovery before another change.")
    } catch (error) {
      if (!intent.deleted && hasErrorCode(error, "ENOENT") && intent.beforeDigest === null) return null
      if (!(intent.deleted && hasErrorCode(error, "ENOENT"))) throw error
    }
    try {
      if (intent.flags) await writeAtomicFile(this.flagsFile(file), bytes(intent.flags), { overwrite: true })
      await writeAtomicFile(this.intentFile(file, operationId), bytes({ ...intent, committed: true }), { overwrite: true })
    } catch (cause) {
      throw new RuntimeError("COMMIT_UNKNOWN", "The lifecycle change is present, but its receipt or flags could not be confirmed. Retry the same operation ID.", { cause })
    }
    return intent.receipt
  }
  private async recoverPending(file: string, signal?: AbortSignal): Promise<void> {
    const directory = path.join(path.dirname(file), `.${path.basename(file)}.lifecycle`)
    let entries: string[]
    try { entries = (await readdir(directory)).filter((name) => name.endsWith(".json")).sort() }
    catch (error) { if (hasErrorCode(error, "ENOENT")) return; throw new RuntimeError("STORAGE_UNAVAILABLE", "Local lifecycle journals could not be listed.", { cause: error }) }
    for (const name of entries) {
      checkAbort(signal)
      const intentPath = path.join(directory, name)
      const intent = await this.readIntent(intentPath)
      if (!intent || intent.committed) continue
      const operationId = intent.operationId ?? (intent.receipt.result?.ok ? intent.receipt.result.operationId : undefined)
      if (!operationId || this.intentFile(file, operationId) !== intentPath) {
        throw new RuntimeError("COMMIT_UNKNOWN", "An interrupted lifecycle change cannot be matched to its operation ID. Preserve its journal before retrying.")
      }
      await this.recovered(file, operationId, intent.requestHash)
    }
  }
  async findMutationReceipt(target: DocumentTarget, operationId: string, signal?: AbortSignal): Promise<MutationReceipt | null> {
    const file = await this.file(target, true)
    return withFileLock(file, async () => {
      await this.recoverPending(file, signal)
      const intent = await this.readIntent(this.intentFile(file, operationId))
      if (!intent) return null
      const recovered = await this.recovered(file, operationId, intent.requestHash)
      if (!recovered?.result?.ok) return null
      return { operationId, requestHash: recovered.requestHash, result: recovered.result, recordedAt: recovered.recordedAt ?? new Date().toISOString() }
    }, { signal })
  }
  async list(request: DocumentListRequest, _actor: OperationActor, signal?: AbortSignal): Promise<DocumentListResult> {
    if (request.scope.kind !== "local") throw new RuntimeError("WRONG_TARGET", "Choose a local document collection.")
    const directory = await resolveProjectPath(this.root, request.scope.rootPath)
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100) throw new RuntimeError("INVALID_INPUT", "Document list limits must be between 1 and 100.")
    const query = request.query?.trim().toLowerCase() ?? ""
    if (query.length > 200) throw new RuntimeError("INVALID_INPUT", "Document search text cannot exceed 200 characters.")
    const scopeDigest = await digest({ directory, query, includeTrashed: request.includeTrashed === true })
    const cursor = request.cursor === undefined ? "" : decodeCursor(request.cursor, scopeDigest)
    let entries: Dirent[]
    try { entries = await readdir(directory, { encoding: "utf8", withFileTypes: true }) }
    catch (cause) { throw new RuntimeError(hasErrorCode(cause, "ENOENT") ? "TARGET_NOT_FOUND" : "STORAGE_UNAVAILABLE", "The local document collection could not be listed.", { cause }) }
    const candidates = entries.filter(entry => entry.isFile() && entry.name.endsWith(".underleaf") && entry.name > cursor)
      .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    const documents: DocumentListResult["documents"][number][] = []
    let last = cursor
    let truncated = false
    for (let index = 0; index < candidates.length; index += 1) {
      const entry = candidates[index]
      if (!entry) continue
      if (index >= MAX_LOCAL_LIST_SCAN) { truncated = true; break }
      checkAbort(signal)
      const file = path.join(directory, entry.name), target = { kind: "local" as const, path: file }
      const summary = await withFileLock(file, async () => {
        await this.recoverPending(file, signal)
        const read = await this.repository.read(target, undefined, signal)
        if (read.kind !== "found") return null
        const flags = await this.flags(file)
        if (flags.trashed && !request.includeTrashed || query && !read.snapshot.document.title.toLowerCase().includes(query)) return null
        return { target, title: read.snapshot.document.title, updatedAt: read.snapshot.document.updatedAt, revision: read.snapshot.revision, ...flags }
      }, { signal })
      if (summary && documents.length >= request.limit) { truncated = true; break }
      if (summary) documents.push(summary)
      last = entry.name
    }
    if (!truncated && candidates.length > MAX_LOCAL_LIST_SCAN) truncated = true
    return {
      documents,
      truncated,
      ...(truncated ? { nextCursor: encodeCursor({ version: 1, scopeDigest, lastName: last }) } : {}),
    }
  }
  async create(request: Parameters<DocumentLifecyclePort["create"]>[0], signal?: AbortSignal) {
    if (request.scope.kind !== "local") throw new RuntimeError("WRONG_TARGET", "Choose a local document collection.")
    const document = "document" in request
      ? UNDERLEAF_DOCUMENT_SCHEMA.parse(request.document)
      : await prepareLocalBlankDocument(this.root, { rootPath: request.scope.rootPath, title: request.title, operationId: request.operationId }, signal)
    const safeName = document.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 100) || "Untitled"
    const fileName = request.fileName === undefined
      ? `${safeName}-${(await digest(request.operationId)).slice(0, 8)}.underleaf`
      : request.fileName.endsWith(".underleaf") ? request.fileName : `${request.fileName}.underleaf`
    const target = { kind: "local" as const, path: path.join(request.scope.rootPath, fileName) }
    return this.createAt(target, document, request.operationId, signal)
  }
  async createAt(target: Extract<DocumentTarget, { kind: "local" }>, document: UnderleafDocument, operationId: string, signal?: AbortSignal, identityHash?: string) {
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.parse(document)
    const file = await this.file(target, true)
    const canonicalTarget = { kind: "local" as const, path: file }
    const requestHash = identityHash ?? await digest({ action: "create", target: canonicalTarget, document: parsed })
    await mkdir(path.dirname(file), { recursive: true })
    return withFileLock(file, async () => {
      await this.recoverPending(file, signal)
      await this.identities.bind(file, operationId, "lifecycle", requestHash, signal)
      const recovered = await this.recovered(file, operationId, requestHash)
      if (recovered) return { target: recovered.target, revision: recovered.revision }
      const data = bytes(parsed), receipt = { requestHash, target: canonicalTarget, revision: await documentRevision(parsed) }
      const intent = { operationId, requestHash, beforeDigest: null, afterDigest: fileDigest(data), receipt }
      await writeAtomicFile(this.intentFile(file, operationId), bytes(intent), { overwrite: true })
      await publishFileUnderLock(file, data, { signal })
      try { await writeAtomicFile(this.intentFile(file, operationId), bytes({ ...intent, committed: true }), { overwrite: true }) }
      catch (cause) { throw new RuntimeError("COMMIT_UNKNOWN", "The document was created, but its receipt could not be confirmed. Retry the same operation ID.", { cause }) }
      return { target: canonicalTarget, revision: receipt.revision }
    }, { signal })
  }
  async rename(request: Parameters<DocumentLifecyclePort["rename"]>[0], signal?: AbortSignal): Promise<OperationSuccessResult> {
    const target = { kind: "local" as const, path: await this.file(request.target) }
    const result = await createDocumentOperationService({ repository: this.repository }).apply({ apiVersion: 1, operationId: request.operationId, target, expectedRevision: request.expectedRevision, operations: [{ name: "setTitle", args: { title: request.title } }] }, request.actor, signal)
    if (!result.ok) throw new RuntimeError(result.error.code, result.error.message, { retryable: result.error.retryable })
    return result
  }
  async duplicate(request: Parameters<DocumentLifecyclePort["duplicate"]>[0], signal?: AbortSignal) {
    const file = await this.file(request.target, true), suffix = (await digest(request.operationId)).slice(0, 12)
    const target = { kind: "local" as const, path: path.join(path.dirname(file), `${path.basename(file, ".underleaf")}-copy-${suffix}.underleaf`) }
    const sourceTarget = { kind: "local" as const, path: file }
    const requestHash = await digest({ action: "duplicate", target: sourceTarget, expectedRevision: request.expectedRevision })
    const previous = await withFileLock(target.path, async () => {
      await this.recoverPending(target.path, signal)
      return this.recovered(target.path, request.operationId, requestHash)
    }, { signal })
    if (previous) return { target: previous.target, revision: previous.revision }
    const read = await this.repository.read(sourceTarget, undefined, signal)
    if (read.kind !== "found") throw new RuntimeError("TARGET_NOT_FOUND", "The source document does not exist.")
    if (read.snapshot.fileDigest !== request.expectedRevision.fileDigest) throw new RuntimeError("STALE_REVISION", "The source document changed before duplication.")
    const cloneId = (id: string) => `copy-${suffix}-${fileDigest(new TextEncoder().encode(id)).slice(0, 24)}`
    const clone = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(clone)
      if (!value || typeof value !== "object") return value
      const record = value as Record<string, unknown>
      return Object.fromEntries(Object.entries(record).map(([key, val]) => [key, key === "id" && typeof val === "string" ? cloneId(val) : clone(val)]))
    }
    const source = read.snapshot.document
    const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({ ...source, id: cloneId(source.id), title: `${source.title} (copy)`.slice(0, 500), content: clone(source.content) })
    return this.createAt(target, document, request.operationId, signal, requestHash)
  }
  private async mutate(request: TargetRequest, patch: Partial<z.infer<typeof flagsSchema>> | "delete", signal?: AbortSignal): Promise<OperationSuccessResult> {
    const file = await this.file(request.target, true), target = { kind: "local" as const, path: file }
    const requestHash = await digest({ target, expectedRevision: request.expectedRevision, patch })
    return withFileLock(file, async () => {
      await this.recoverPending(file, signal)
      await this.identities.bind(file, request.operationId, "lifecycle", requestHash, signal)
      const recovered = await this.recovered(file, request.operationId, requestHash)
      if (recovered?.result?.ok) return recovered.result
      const current = await this.repository.read(target, undefined, signal)
      if (current.kind !== "found") throw new RuntimeError("TARGET_NOT_FOUND", "The local document does not exist.")
      if (current.snapshot.fileDigest !== request.expectedRevision.fileDigest) throw new RuntimeError("STALE_REVISION", "The local document changed. Read it before retrying.")
      const previousTimestamp = Date.parse(current.snapshot.document.updatedAt)
      const updatedAt = new Date(Math.max(Date.now(), Number.isFinite(previousTimestamp) ? previousTimestamp + 1 : 0)).toISOString()
      const data = bytes({ ...current.snapshot.document, updatedAt })
      const flags = patch === "delete" ? undefined : { ...await this.flags(file), ...patch }
      const result: OperationSuccessResult = { apiVersion: 1, ok: true, operationId: request.operationId, target, applied: true, persisted: true, writeKnown: true, revision: current.snapshot.revision, ...(patch === "delete" ? {} : { fileDigest: fileDigest(data) }), changes: { inserted: [], updated: [], removed: [] }, diagnostics: [] }
      const receipt = { requestHash, target, revision: result.revision, result, recordedAt: new Date().toISOString() }
      const intent = { operationId: request.operationId, requestHash, beforeDigest: current.snapshot.fileDigest, afterDigest: fileDigest(data), flags, receipt, deleted: patch === "delete" }
      await writeAtomicFile(this.intentFile(file, request.operationId), bytes(intent), { overwrite: true })
      checkAbort(signal)
      if (patch === "delete") await unlink(file)
      else {
        await publishFileUnderLock(file, data, { expectedDigest: request.expectedRevision.fileDigest, signal })
      }
      try {
        if (flags) await writeAtomicFile(this.flagsFile(file), bytes(flags), { overwrite: true })
        await writeAtomicFile(this.intentFile(file, request.operationId), bytes({ ...intent, committed: true }), { overwrite: true })
      } catch (cause) {
        throw new RuntimeError("COMMIT_UNKNOWN", "The lifecycle change was written, but its receipt could not be confirmed. Retry the same operation ID.", { cause })
      }
      return result
    }, { signal })
  }
  setStarred(request: Parameters<DocumentLifecyclePort["setStarred"]>[0], signal?: AbortSignal) { return this.mutate(request, { starred: request.starred }, signal) }
  trash(request: TargetRequest, signal?: AbortSignal) { return this.mutate(request, { trashed: true }, signal) }
  restore(request: TargetRequest, signal?: AbortSignal) { return this.mutate(request, { trashed: false }, signal) }
  delete(request: TargetRequest, signal?: AbortSignal) { return this.mutate(request, "delete", signal) }
}
