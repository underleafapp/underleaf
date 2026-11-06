import { OPERATION_RESULT_SCHEMA } from "@underleaf/contracts/agent/results"
import { documentRevision } from "@underleaf/document-core/digest"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import type {
  CommitMutationRequest,
  CommitMutationOutcome,
  DocumentRepository,
  MutationReceipt,
  RepositoryDocument,
  RepositoryReadOutcome,
} from "@underleaf/application-core/ports/documents"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { digest } from "@underleaf/document-core/digest"
import { canonicalJson } from "../utils/canonical-json"
import { draftVersionKey, r2Key } from "../utils/drafts"
import { commitDraftSave, isReferencedDraftObject } from "../utils/draft-commits"
import type { AgentActor } from "../auth/agent-service"
import type { ApiEnv, ObjectStorageEnv } from "../types/environment"

export type CloudDocumentEnv = ApiEnv & ObjectStorageEnv

interface DraftRow {
  id: string
  user_id: string
  title: string
  updated_at: number
  created_at: number
  version: number
  node_count: number
  document_version: number
  object_key: string | null
  starred_at: number | null
  trashed_at: number | null
}

interface OperationReceiptRow {
  operation_id: string
  request_hash: string
  result_json: string
  created_at: number
}

function isCloudTarget(target: DocumentTarget): target is Extract<DocumentTarget, { kind: "cloud" }> {
  return target.kind === "cloud" && target.profile === "personal"
}

function parseReceipt(row: OperationReceiptRow): MutationReceipt | null {
  try {
    const parsed = OPERATION_RESULT_SCHEMA.safeParse(JSON.parse(row.result_json))
    if (!parsed.success || !parsed.data.ok || parsed.data.operationId !== row.operation_id) return null
    return {
      operationId: row.operation_id,
      requestHash: row.request_hash,
      result: parsed.data,
      recordedAt: new Date(row.created_at).toISOString(),
    }
  } catch {
    return null
  }
}

function eventActor(userId: string, actor?: AgentActor): AgentActor {
  return actor ?? { type: "user", userId }
}

/** A room commits agent writes as the owner; the operation actor still says who asked. */
function commitActor(userId: string, request: CommitMutationRequest): AgentActor {
  if (request.actor.source === "website") return eventActor(userId)
  return { type: "agent", userId, ...(request.actor.grantId ? { grantId: request.actor.grantId } : {}) }
}

export function createCloudDocumentRepository(
  env: CloudDocumentEnv,
  userId: string,
  actor?: AgentActor,
): DocumentRepository {
  async function read(
    target: DocumentTarget,
    options?: { minimumServerVersion?: number },
  ): Promise<RepositoryReadOutcome> {
    if (!isCloudTarget(target)) return { kind: "not-found" }
    const row = await env.DB.prepare(
      `SELECT id, user_id, title, updated_at, created_at, version, node_count,
              document_version, object_key, starred_at, trashed_at
       FROM drafts WHERE id = ? AND user_id = ?`,
    ).bind(target.documentId, userId).first<DraftRow>()
    if (!row || row.document_version !== 2) return { kind: "not-found" }
    if (options?.minimumServerVersion !== undefined && row.version < options.minimumServerVersion) {
      return { kind: "version-not-visible", actualVersion: row.version }
    }
    const object = await env.DATA_BUCKET.get(row.object_key || r2Key(userId, target.documentId))
    if (!object) return { kind: "not-found" }
    let raw: unknown
    try {
      raw = await object.json()
    } catch {
      throw new Error("Stored document object is not valid JSON")
    }
    const validated = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(raw)
    if (!validated.success || validated.data.id !== target.documentId) {
      throw new Error("Stored document failed canonical V2 validation")
    }
    const revision = await documentRevision(validated.data)
    const snapshot: RepositoryDocument = {
      target,
      document: validated.data,
      revision,
      serverVersion: row.version,
      writable: row.trashed_at === null,
    }
    return { kind: "found", snapshot }
  }

  async function findMutationReceipt(target: DocumentTarget, operationId: string): Promise<MutationReceipt | null> {
    if (!isCloudTarget(target)) return null
    const row = await env.DB.prepare(
      `SELECT operation_id, request_hash, result_json, created_at
       FROM document_operation_receipts
       WHERE user_id = ? AND draft_id = ? AND operation_id = ?`,
    ).bind(userId, target.documentId, operationId).first<OperationReceiptRow>()
    if (!row) return null
    const receipt = parseReceipt(row)
    if (!receipt) throw new Error("Stored operation receipt is malformed")
    return receipt
  }

  async function currentVersion(target: Extract<DocumentTarget, { kind: "cloud" }>): Promise<{ revision: string; serverVersion: number } | null> {
    const row = await env.DB.prepare(
      `SELECT object_key, version FROM drafts WHERE id = ? AND user_id = ? AND document_version = 2`,
    ).bind(target.documentId, userId).first<{ object_key: string | null; version: number }>()
    if (!row) return null
    const object = await env.DATA_BUCKET.get(row.object_key || r2Key(userId, target.documentId))
    if (!object) return null
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(await object.json())
    if (!parsed.success || parsed.data.id !== target.documentId) return null
    return { revision: await documentRevision(parsed.data), serverVersion: row.version }
  }

  async function commitMutation(request: CommitMutationRequest): Promise<CommitMutationOutcome> {
    if (!isCloudTarget(request.target) || request.target.documentId !== request.document.id) {
      return { kind: "operation-id-reused" }
    }
    const expectedVersion = request.expectedRevision.serverVersion
    if (expectedVersion === undefined || !request.expectedRevision.revision) return { kind: "operation-id-reused" }
    const current = await env.DB.prepare(
      `SELECT version, document_version, object_key, trashed_at
       FROM drafts WHERE id = ? AND user_id = ?`,
    ).bind(request.target.documentId, userId).first<Pick<DraftRow, "version" | "document_version" | "object_key" | "trashed_at">>()
    if (!current || current.document_version !== 2 || current.trashed_at !== null) {
      return { kind: "conflict", currentRevision: "missing-or-unavailable" }
    }
    if (current.version !== expectedVersion) {
      const latest = await currentVersion(request.target)
      return { kind: "conflict", currentRevision: latest?.revision ?? "unavailable", currentServerVersion: latest?.serverVersion ?? current.version }
    }

    const nextVersion = current.version + 1
    const objectKey = draftVersionKey(userId, request.target.documentId, await digest(`${request.operationId}:${request.requestHash}`))
    let staged = false
    try {
      await env.DATA_BUCKET.put(objectKey, canonicalJson(request.document), {
        httpMetadata: { contentType: "application/json" },
      })
      staged = true
      const parsedResult = OPERATION_RESULT_SCHEMA.safeParse({
        ...request.preparedResult,
        persisted: true,
        writeKnown: true,
        serverVersion: nextVersion,
        ...(env.FRONTEND_URL ? { webUrl: new URL(`/new?draft=${encodeURIComponent(request.target.documentId)}`, env.FRONTEND_URL).toString() } : {}),
      })
      if (!parsedResult.success || !parsedResult.data.ok) return { kind: "unknown" }
      const pointer = env.DB.prepare(
        `UPDATE drafts SET title = ?, updated_at = ?, node_count = ?, object_key = ?, version = version + 1
         WHERE id = ? AND user_id = ? AND document_version = 2 AND version = ? AND trashed_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM draft_tombstones WHERE id = ?)
           AND NOT EXISTS (SELECT 1 FROM document_operation_receipts WHERE user_id = ? AND draft_id = ? AND operation_id = ?)
         RETURNING version`,
      ).bind(
        request.document.title,
        Date.now(),
        request.document.content.length,
        objectKey,
        request.target.documentId,
        userId,
        expectedVersion,
        request.target.documentId,
        userId,
        request.target.documentId,
        request.operationId,
      )
      const results = await commitDraftSave(env, pointer, {
        userId,
        draftId: request.target.documentId,
        mutationId: request.operationId,
        hash: request.requestHash,
        now: Date.now(),
        objectKey,
        serverVersion: nextVersion,
        actor: actor ?? commitActor(userId, request),
        summary: request.summary,
        operationReceipt: { requestHash: request.requestHash, resultJson: JSON.stringify(parsedResult.data) },
      })
      const committedVersion = results[0]?.results?.[0]?.version
      if (committedVersion === nextVersion) {
        return {
          kind: "committed",
          receipt: {
            operationId: request.operationId,
            requestHash: request.requestHash,
            result: parsedResult.data,
            recordedAt: new Date().toISOString(),
          },
        }
      }

      const receipt = await findMutationReceipt(request.target, request.operationId)
      if (receipt) return receipt.requestHash === request.requestHash
        ? { kind: "committed", receipt }
        : { kind: "operation-id-reused" }
      const latest = await currentVersion(request.target)
      return { kind: "conflict", currentRevision: latest?.revision ?? "unavailable", currentServerVersion: latest?.serverVersion }
    } catch {
      const receipt = await findMutationReceipt(request.target, request.operationId).catch(() => null)
      if (receipt) return receipt.requestHash === request.requestHash
        ? { kind: "committed", receipt }
        : { kind: "operation-id-reused" }
      if (staged && !(await isReferencedDraftObject(env.DB, request.target.documentId, objectKey).catch(() => true))) {
        await env.DATA_BUCKET.delete(objectKey).catch(() => undefined)
      }
      return { kind: "unknown" }
    }
  }

  return { read, findMutationReceipt, commitMutation }
}
