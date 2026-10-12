import { createDocumentOperationService } from "@underleaf/application-core/operations"
import type {
  DocumentLifecyclePort,
  DocumentListRequest,
  DocumentListResult,
  OperationActor,
  OperationSuccessResult,
} from "@underleaf/application-core/documents"
import { ApplicationServiceError } from "@underleaf/application-core/errors"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { OPERATION_RESULT_SCHEMA, type ChangeSet } from "@underleaf/contracts/agent/results"
import { canonicalJson, digest, documentRevision } from "@underleaf/document-core/digest"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import type { CloudDocumentEnv } from "./cloud-repository"
import { createCloudDocumentRepository } from "./cloud-repository"
import { changeEventStatement } from "../utils/change-feed"
import { commitDraftSave } from "../utils/draft-commits"
import { deleteDraftResource, draftVersionKey, r2Key } from "../utils/drafts"
import type { AgentActor } from "../auth/agent-service"
import { listCloudDocuments } from "./cloud-document-list"
import { claimLifecycleCreation, prepareCloudBlankDocument } from "./cloud-lifecycle-claims"

export type CloudDocumentLifecycleEnv = CloudDocumentEnv

interface DraftRow {
  id: string
  user_id: string
  title: string
  version: number
  document_version: number
  object_key: string | null
  starred_at: number | null
  trashed_at: number | null
}

interface LifecycleReceiptRow {
  request_hash: string
  result_json: string
  created_at: number
}

const EMPTY_CHANGE_SET: ChangeSet = { inserted: [], updated: [], removed: [] }

function toAgentActor(actor: OperationActor): AgentActor {
  return {
    type: actor.source === "website" ? "user" : "agent",
    userId: actor.principalId ?? "",
    ...(actor.grantId ? { grantId: actor.grantId } : {}),
  }
}

function successResult(input: {
  operationId: string
  target: DocumentTarget
  revision: string
  serverVersion: number
  applied: boolean
  webUrl?: string
}): OperationSuccessResult {
  return OPERATION_RESULT_SCHEMA.parse({
    apiVersion: 1,
    ok: true,
    operationId: input.operationId,
    target: input.target,
    applied: input.applied,
    persisted: true,
    writeKnown: true,
    revision: input.revision,
    serverVersion: input.serverVersion,
    ...(input.webUrl ? { webUrl: input.webUrl } : {}),
    changes: EMPTY_CHANGE_SET,
    diagnostics: [],
  }) as OperationSuccessResult
}

function webUrl(env: CloudDocumentEnv, documentId: string): string | undefined {
  if (!env.FRONTEND_URL) return undefined
  try {
    const url = new URL(`/new?draft=${encodeURIComponent(documentId)}`, env.FRONTEND_URL)
    return /^https?:$/.test(url.protocol) ? url.toString() : undefined
  } catch {
    return undefined
  }
}

async function readReceipt(
  env: CloudDocumentEnv,
  userId: string,
  resourceId: string,
  operationId: string,
): Promise<{ requestHash: string; result: OperationSuccessResult; createdAt: number } | null> {
  const row = await env.DB.prepare(`SELECT request_hash, result_json, created_at
    FROM document_lifecycle_receipts WHERE user_id = ? AND resource_id = ? AND operation_id = ?`)
    .bind(userId, resourceId, operationId).first<LifecycleReceiptRow>()
  if (!row) return null
  let raw: unknown
  try {
    raw = JSON.parse(row.result_json)
  } catch {
    throw new ApplicationServiceError("STORAGE_UNAVAILABLE", "The saved lifecycle receipt is invalid.", true)
  }
  const parsed = OPERATION_RESULT_SCHEMA.safeParse(raw)
  if (!parsed.success || !parsed.data.ok || parsed.data.operationId !== operationId) {
    throw new ApplicationServiceError("STORAGE_UNAVAILABLE", "The saved lifecycle receipt is invalid.", true)
  }
  return { requestHash: row.request_hash, result: parsed.data, createdAt: row.created_at }
}

function assertSameRequest(
  receipt: { requestHash: string; result: OperationSuccessResult },
  requestHash: string,
): OperationSuccessResult {
  if (receipt.requestHash !== requestHash) {
    throw new ApplicationServiceError("OPERATION_ID_REUSED", "This operationId is already bound to a different request.")
  }
  return receipt.result
}

function replayedDetails<T extends { target: DocumentTarget; revision: string; serverVersion?: number }>(
  receipt: { requestHash: string; result: OperationSuccessResult },
  requestHash: string,
): T {
  const result = assertSameRequest(receipt, requestHash)
  return {
    target: result.target,
    revision: result.revision,
    ...(result.serverVersion === undefined ? {} : { serverVersion: result.serverVersion }),
  } as T
}

async function loadOwnedDraft(
  env: CloudDocumentEnv,
  userId: string,
  target: Extract<DocumentTarget, { kind: "cloud" }>,
): Promise<{ row: DraftRow; document: UnderleafDocument; revision: string }> {
  if (target.profile !== "personal") throw new ApplicationServiceError("WRONG_TARGET", "The requested cloud profile is not available.")
  const row = await env.DB.prepare(`SELECT id, user_id, title, version, document_version, object_key,
      starred_at, trashed_at FROM drafts WHERE id = ? AND user_id = ?`)
    .bind(target.documentId, userId).first<DraftRow>()
  if (!row || row.document_version !== 2) throw new ApplicationServiceError("TARGET_NOT_FOUND", "The selected document does not exist.")
  const object = await env.DATA_BUCKET.get(row.object_key || r2Key(userId, target.documentId))
  if (!object) throw new ApplicationServiceError("STORAGE_UNAVAILABLE", "The selected document object is missing.", true)
  let raw: unknown
  try {
    raw = await object.json()
  } catch {
    throw new ApplicationServiceError("DOCUMENT_INVALID", "The selected document object is not valid JSON.")
  }
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(raw)
  if (!parsed.success || parsed.data.id !== target.documentId) {
    throw new ApplicationServiceError("DOCUMENT_INVALID", "The selected document object failed V2 validation.")
  }
  return { row, document: parsed.data, revision: await documentRevision(parsed.data) }
}

function verifyExpected(
  target: Extract<DocumentTarget, { kind: "cloud" }>,
  expected: { revision?: string; serverVersion?: number },
  current: { row: DraftRow; revision: string },
): void {
  if (expected.serverVersion !== current.row.version || expected.revision !== current.revision) {
    throw new ApplicationServiceError("STALE_REVISION", "The document changed since it was read.", true,
      "Read the latest revision and retry with a new operationId.", {
        documentId: target.documentId,
        currentRevision: current.revision,
        currentServerVersion: current.row.version,
      })
  }
}

async function createNewDocument(
  env: CloudDocumentEnv,
  input: {
    userId: string
    target: Extract<DocumentTarget, { kind: "cloud" }>
    document: UnderleafDocument
    operationId: string
    requestHash: string
    receiptResourceId: string
    actor: OperationActor
  },
): Promise<OperationSuccessResult> {
  const revision = await documentRevision(input.document)
  const keyId = await digest(`${input.operationId}:${input.requestHash}`)
  const objectKey = draftVersionKey(input.userId, input.target.documentId, keyId)
  const result = successResult({
    operationId: input.operationId,
    target: input.target,
    revision,
    serverVersion: 1,
    applied: true,
    webUrl: webUrl(env, input.target.documentId),
  })
  let staged = false
  try {
    await env.DATA_BUCKET.put(objectKey, canonicalJson(input.document), { httpMetadata: { contentType: "application/json" } })
    staged = true
    const pointer = env.DB.prepare(`INSERT INTO drafts
      (id, user_id, title, updated_at, created_at, version, node_count, document_version, object_key)
      SELECT ?, ?, ?, ?, ?, 1, ?, 2, ?
      WHERE NOT EXISTS (SELECT 1 FROM draft_tombstones WHERE id = ?)
      ON CONFLICT (id) DO NOTHING RETURNING version`)
      .bind(input.target.documentId, input.userId, input.document.title, Date.now(), Date.now(),
        input.document.content.length, objectKey, input.target.documentId)
    const committed = await commitDraftSave(env, pointer, {
      userId: input.userId,
      draftId: input.target.documentId,
      mutationId: input.operationId,
      hash: input.requestHash,
      now: Date.now(),
      objectKey,
      serverVersion: 1,
      actor: toAgentActor(input.actor),
      lifecycleReceipt: {
        resourceId: input.receiptResourceId,
        requestHash: input.requestHash,
        resultJson: JSON.stringify(result),
      },
    })
    const receipt = await readReceipt(env, input.userId, input.receiptResourceId, input.operationId)
    if (receipt) return assertSameRequest(receipt, input.requestHash)
    if (committed[0]?.results?.[0]?.version === 1) {
      throw new ApplicationServiceError("STORAGE_UNAVAILABLE", "The document was committed without a durable operation receipt.", true)
    }
    throw new ApplicationServiceError("CONFLICT", "A document with this id already exists.")
  } catch (error) {
    const receipt = await readReceipt(env, input.userId, input.receiptResourceId, input.operationId).catch(() => null)
    if (receipt) return assertSameRequest(receipt, input.requestHash)
    if (staged) {
      const referenced = await env.DB.prepare(`SELECT id FROM drafts WHERE id = ? AND object_key = ?
        UNION SELECT draft_id AS id FROM draft_commits WHERE draft_id = ? AND object_key = ? LIMIT 1`)
        .bind(input.target.documentId, objectKey, input.target.documentId, objectKey).first()
      if (!referenced) await env.DATA_BUCKET.delete(objectKey).catch(() => undefined)
    }
    if (error instanceof ApplicationServiceError) throw error
    throw new ApplicationServiceError("STORAGE_UNAVAILABLE", "The document could not be committed safely.", true)
  }
}

async function updateMetadata(
  env: CloudDocumentEnv,
  userId: string,
  request: {
    target: Extract<DocumentTarget, { kind: "cloud" }>
    expectedRevision: { revision?: string; serverVersion?: number }
    operationId: string
    actor: OperationActor
    action: "star" | "trash" | "restore"
    starred?: boolean
  },
): Promise<OperationSuccessResult> {
  const requestHash = await digest({
    operationId: request.operationId,
    target: request.target,
    expectedRevision: request.expectedRevision,
    action: request.action,
    ...(request.starred === undefined ? {} : { starred: request.starred }),
  })
  const prior = await readReceipt(env, userId, request.target.documentId, request.operationId)
  if (prior) return assertSameRequest(prior, requestHash)

  const current = await loadOwnedDraft(env, userId, request.target)
  verifyExpected(request.target, request.expectedRevision, current)
  const desiredStarred = request.action === "star"
    ? (request.starred ? (current.row.starred_at ?? Date.now()) : null)
    : current.row.starred_at
  const desiredTrashed = request.action === "trash" ? (current.row.trashed_at ?? Date.now())
    : request.action === "restore" ? null : current.row.trashed_at
  const shouldChange = desiredStarred !== current.row.starred_at || desiredTrashed !== current.row.trashed_at
  const result = successResult({
    operationId: request.operationId,
    target: request.target,
    revision: current.revision,
    serverVersion: current.row.version,
    applied: shouldChange,
  })
  const now = Date.now()
  const statements: D1PreparedStatement[] = []
  if (shouldChange) {
    statements.push(env.DB.prepare(`UPDATE drafts SET starred_at = ?, trashed_at = ?
      WHERE id = ? AND user_id = ? AND document_version = 2 AND version = ? AND object_key IS ?
        AND starred_at IS ? AND trashed_at IS ? RETURNING id`)
      .bind(desiredStarred, desiredTrashed, request.target.documentId, userId, current.row.version,
        current.row.object_key, current.row.starred_at, current.row.trashed_at))
    statements.push(changeEventStatement(env.DB, {
      userId,
      draftId: request.target.documentId,
      type: "document.metadata_updated",
      occurredAt: now,
      actor: toAgentActor(request.actor),
      payload: {
        operationId: request.operationId,
        starred: desiredStarred !== null,
        trashed: desiredTrashed !== null,
      },
      onlyIfPreviousStatementChanged: true,
      onlyIfDraftMetadata: { starredAt: desiredStarred, trashedAt: desiredTrashed },
    }))
  }
  statements.push(env.DB.prepare(`INSERT OR IGNORE INTO document_lifecycle_receipts
      (user_id, resource_id, operation_id, request_hash, result_json, created_at)
      SELECT ?, ?, ?, ?, ?, ? WHERE ${shouldChange ? "changes() > 0 AND " : ""}EXISTS (
        SELECT 1 FROM drafts WHERE id = ? AND user_id = ? AND document_version = 2 AND version = ?
          AND object_key IS ? AND starred_at IS ? AND trashed_at IS ?
      )`)
    .bind(userId, request.target.documentId, request.operationId, requestHash, JSON.stringify(result), now,
      request.target.documentId, userId, current.row.version, current.row.object_key, desiredStarred, desiredTrashed))
  const committed = await env.DB.batch(statements)
  if ((committed[committed.length - 1]?.meta.changes ?? 0) !== 1) {
    const receipt = await readReceipt(env, userId, request.target.documentId, request.operationId)
    if (receipt) return assertSameRequest(receipt, requestHash)
    throw new ApplicationServiceError("CONFLICT", "Document metadata changed before the operation committed.", true)
  }
  return result
}

async function permanentlyDelete(
  env: CloudDocumentEnv,
  userId: string,
  request: {
    target: Extract<DocumentTarget, { kind: "cloud" }>
    expectedRevision: { revision?: string; serverVersion?: number }
    operationId: string
    actor: OperationActor
  },
): Promise<OperationSuccessResult> {
  const requestHash = await digest({ operationId: request.operationId, target: request.target, expectedRevision: request.expectedRevision, action: "delete" })
  const prior = await readReceipt(env, userId, request.target.documentId, request.operationId)
  if (prior) return assertSameRequest(prior, requestHash)
  const current = await loadOwnedDraft(env, userId, request.target)
  verifyExpected(request.target, request.expectedRevision, current)
  const result = successResult({
    operationId: request.operationId,
    target: request.target,
    revision: current.revision,
    serverVersion: current.row.version,
    applied: true,
  })
  let status: Awaited<ReturnType<typeof deleteDraftResource>>
  try {
    status = await deleteDraftResource(env.DB, env.DATA_BUCKET, request.target.documentId, userId, userId,
      toAgentActor(request.actor), {
        resourceId: request.target.documentId,
        operationId: request.operationId,
        requestHash,
        resultJson: JSON.stringify(result),
        expectedVersion: current.row.version,
        expectedObjectKey: current.row.object_key,
      })
  } catch {
    // D1 may have committed even when R2 cleanup or its acknowledgement failed.
    const receipt = await readReceipt(env, userId, request.target.documentId, request.operationId).catch(() => null)
    if (receipt) return assertSameRequest(receipt, requestHash)
    throw new ApplicationServiceError("STORAGE_UNAVAILABLE", "The document could not be deleted safely.", true)
  }
  if (status === "ok") return result
  const receipt = await readReceipt(env, userId, request.target.documentId, request.operationId)
  if (receipt) return assertSameRequest(receipt, requestHash)
  if (status === "forbidden") throw new ApplicationServiceError("FORBIDDEN", "The selected document is not owned by this account.")
  throw new ApplicationServiceError("TARGET_NOT_FOUND", "The selected document does not exist.")
}

export function createCloudDocumentLifecyclePort(
  env: CloudDocumentEnv,
  userId: string,
): DocumentLifecyclePort {
  const repository = createCloudDocumentRepository(env, userId)
  const operationService = createDocumentOperationService({ repository })
  return {
    list(request: DocumentListRequest): Promise<DocumentListResult> {
      return listCloudDocuments(env, userId, request)
    },

    async create(request) {
      if (request.scope.kind !== "cloud") throw new ApplicationServiceError("WRONG_TARGET", "Document creation requires a cloud profile.")
      if (request.scope.profile !== "personal") throw new ApplicationServiceError("WRONG_TARGET", "The requested cloud profile is not available.")
      const document = "document" in request ? UNDERLEAF_DOCUMENT_SCHEMA.parse(request.document) : await prepareCloudBlankDocument(env, userId, request)
      if (document.id.length > 500) throw new ApplicationServiceError("INVALID_INPUT", "The document id is too long.")
      const target = { kind: "cloud" as const, profile: request.scope.profile, documentId: document.id }
      const requestHash = await digest({ scope: request.scope, operationId: request.operationId, document })
      const prior = await readReceipt(env, userId, document.id, request.operationId)
      if (prior) return replayedDetails(prior, requestHash)
      const result = await createNewDocument(env, {
        userId, target, document, operationId: request.operationId, requestHash,
        receiptResourceId: document.id, actor: request.actor,
      })
      return { target: result.target, revision: result.revision, serverVersion: result.serverVersion }
    },

    async rename(request) {
      if (request.target.kind !== "cloud") throw new ApplicationServiceError("WRONG_TARGET", "Rename requires a cloud target.")
      if (request.target.profile !== "personal") throw new ApplicationServiceError("WRONG_TARGET", "The requested cloud profile is not available.")
      const result = await operationService.apply({
        apiVersion: 1,
        operationId: request.operationId,
        target: request.target,
        expectedRevision: request.expectedRevision,
        operations: [{ name: "setTitle", args: { title: request.title } }],
      }, request.actor)
      if (!result.ok) throw new ApplicationServiceError(result.error.code, result.error.message, result.error.retryable, result.error.recoveryAction, result.error.details)
      return result
    },

    async duplicate(request) {
      if (request.target.kind !== "cloud") throw new ApplicationServiceError("WRONG_TARGET", "Duplicate requires a cloud target.")
      if (request.target.profile !== "personal") throw new ApplicationServiceError("WRONG_TARGET", "The requested cloud profile is not available.")
      const requestHash = await digest({ target: request.target, expectedRevision: request.expectedRevision, operationId: request.operationId, action: "duplicate" })
      const prior = await readReceipt(env, userId, request.target.documentId, request.operationId)
      if (prior) return replayedDetails(prior, requestHash)
      const source = await loadOwnedDraft(env, userId, request.target)
      verifyExpected(request.target, request.expectedRevision, source)
      const claim = await claimLifecycleCreation(env, {
        userId,
        resourceId: request.target.documentId,
        operationId: request.operationId,
        requestHash,
        prefix: "duplicate",
      })
      const createdAt = new Date(claim.createdAt).toISOString()
      const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({
        ...source.document,
        id: claim.targetId,
        createdAt,
        updatedAt: createdAt,
      })
      const target = { kind: "cloud" as const, profile: request.target.profile, documentId: document.id }
      const result = await createNewDocument(env, {
        userId, target, document, operationId: request.operationId, requestHash,
        receiptResourceId: request.target.documentId, actor: request.actor,
      })
      return { target: result.target, revision: result.revision, serverVersion: result.serverVersion }
    },

    async setStarred(request) {
      if (request.target.kind !== "cloud") throw new ApplicationServiceError("WRONG_TARGET", "Star changes require a cloud target.")
      const target = request.target
      if (target.profile !== "personal") throw new ApplicationServiceError("WRONG_TARGET", "The requested cloud profile is not available.")
      return updateMetadata(env, userId, { ...request, target, action: "star" })
    },

    async trash(request) {
      if (request.target.kind !== "cloud") throw new ApplicationServiceError("WRONG_TARGET", "Trash requires a cloud target.")
      const target = request.target
      if (target.profile !== "personal") throw new ApplicationServiceError("WRONG_TARGET", "The requested cloud profile is not available.")
      return updateMetadata(env, userId, { ...request, target, action: "trash" })
    },

    async restore(request) {
      if (request.target.kind !== "cloud") throw new ApplicationServiceError("WRONG_TARGET", "Restore requires a cloud target.")
      const target = request.target
      if (target.profile !== "personal") throw new ApplicationServiceError("WRONG_TARGET", "The requested cloud profile is not available.")
      return updateMetadata(env, userId, { ...request, target, action: "restore" })
    },

    async delete(request) {
      if (request.target.kind !== "cloud") throw new ApplicationServiceError("WRONG_TARGET", "Permanent delete requires a cloud target.")
      const target = request.target
      if (target.profile !== "personal") throw new ApplicationServiceError("WRONG_TARGET", "The requested cloud profile is not available.")
      return permanentlyDelete(env, userId, { ...request, target })
    },
  }
}
