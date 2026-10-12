import { getSessionUser, type User } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/response"
import { isRateLimited } from "../../../utils/rate-limit"
import { readJsonBody, serializedSize, MAX_SNAPSHOT_DATA, MAX_SNAPSHOTS_PER_DRAFT } from "../../../utils/limits"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA as documentSnapshotDataSchema } from "@underleaf/document-core/schema"
import type { ApiEnv, OptionalObjectStorageEnv } from "../../../types/environment"
import { getLogger } from "../../../types/context"
import type { Logger } from "../../../utils/logger"
import { decodePathSegment } from "../../../utils/request"
import { canonicalJson } from "../../../utils/canonical-json"
import type { AgentActor } from "../../../auth/agent-service"
import { changeEventStatement } from "../../../utils/change-feed"
import { documentRevision, digest } from "@underleaf/document-core/digest"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { findMutationReceipt, mutationReceiptStatement, replayedResult, validOperationId } from "../../../utils/mutation-receipts"

type Env = ApiEnv & OptionalObjectStorageEnv

const MAX_SNAPSHOT_ID_LENGTH = 128
const MAX_SNAPSHOT_LABEL_LENGTH = 500
const MAX_AGENT_SESSION_ID_LENGTH = 128

type SessionUser = { user: User; actor?: AgentActor }

interface SnapshotRow {
  id: string
  draft_id: string
  timestamp: number
  title: string
  node_count: number
  type: string
  agent_session_id: string | null
  agent_turn_index: number | null
  parent_snapshot_id: string | null
  label: string | null
  data: string
  request_hash?: string | null
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export async function handleSnapshotList(
  request: Request,
  env: Env,
  rawDraftId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 120, 60, "snapshots")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  if (!rawDraftId) return json({ error: "Missing draft id" }, 400, cors)
  const draftId = decodePathSegment(rawDraftId)
  if (!draftId) return json({ error: "Invalid draft id" }, 400, cors)

  try {
    const rows = await env.DB.prepare(
      `SELECT id, draft_id, timestamp, title, node_count, type,
              agent_session_id, agent_turn_index, parent_snapshot_id, label, data, request_hash
       FROM version_snapshots
       WHERE user_id = ? AND draft_id = ?
         AND EXISTS (SELECT 1 FROM drafts WHERE id = draft_id AND user_id = ? AND document_version = 2)
       ORDER BY timestamp DESC, created_at DESC, id DESC
       LIMIT ?`
    ).bind(userId, draftId, userId, MAX_SNAPSHOTS_PER_DRAFT).all<SnapshotRow>()

    const snapshots: Array<Record<string, unknown>> = []
    for (const r of rows.results || []) {
      try {
        const snapshotData = documentSnapshotDataSchema.parse(JSON.parse(r.data))
        const item: Record<string, unknown> = {
          id: r.id,
          draftId: r.draft_id,
          timestamp: r.timestamp < 100_000_000_000 ? r.timestamp * 1000 : r.timestamp,
          title: r.title,
          nodeCount: r.node_count,
          type: r.type,
          data: snapshotData,
        }
        if (r.agent_session_id !== null && r.agent_session_id !== undefined) item.agentSessionId = r.agent_session_id
        if (r.agent_turn_index !== null && r.agent_turn_index !== undefined) item.agentTurnIndex = r.agent_turn_index
        if (r.parent_snapshot_id !== null && r.parent_snapshot_id !== undefined) item.parentSnapshotId = r.parent_snapshot_id
        if (r.label !== null && r.label !== undefined) item.label = r.label
        if (r.request_hash) item.requestHash = r.request_hash
        snapshots.push(item)
      } catch (err) {
        logger.warn("Skipping corrupt snapshot row", { draftId, id: r.id, error: err })
      }
    }

    return json({ snapshots }, 200, cors)
  } catch (err) {
    logger.error("Failed to list snapshots", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export async function handleSnapshotSave(
  request: Request,
  env: Env,
  rawDraftId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "snapshots")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

    if (!rawDraftId) return json({ error: "Missing draft id" }, 400, cors)
    const draftId = decodePathSegment(rawDraftId)
    if (!draftId) return json({ error: "Invalid draft id" }, 400, cors)

    try {
    const parsed = await readJsonBody<Record<string, unknown>>(request, MAX_SNAPSHOT_DATA + 64 * 1024, cors)
    if (!parsed.ok) return parsed.response
    const body = parsed.body as Record<string, unknown>

    if (typeof body.id !== "string" || !body.id || body.id.length > MAX_SNAPSHOT_ID_LENGTH || !body.data) {
      return json({ error: "Missing required fields: id, data", code: "SNAPSHOT_VALIDATION_FAILED" }, 400, cors)
    }

    const agentSessionId = body.agentSessionId
    if (agentSessionId !== undefined && (typeof agentSessionId !== "string" || agentSessionId.length > MAX_AGENT_SESSION_ID_LENGTH)) {
      return json({ error: "Invalid agentSessionId", code: "SNAPSHOT_VALIDATION_FAILED" }, 400, cors)
    }
    const parentSnapshotId = body.parentSnapshotId
    if (parentSnapshotId !== undefined && (typeof parentSnapshotId !== "string" || parentSnapshotId.length > MAX_SNAPSHOT_ID_LENGTH)) {
      return json({ error: "Invalid parentSnapshotId", code: "SNAPSHOT_VALIDATION_FAILED" }, 400, cors)
    }
    const label = body.label
    if (label !== undefined && (typeof label !== "string" || label.length > MAX_SNAPSHOT_LABEL_LENGTH)) {
      return json({ error: "Invalid snapshot label", code: "SNAPSHOT_VALIDATION_FAILED" }, 400, cors)
    }
    const agentTurnIndex = body.agentTurnIndex
    if (agentTurnIndex !== undefined && (typeof agentTurnIndex !== "number" || !Number.isSafeInteger(agentTurnIndex) || agentTurnIndex < 0)) {
      return json({ error: "Invalid agentTurnIndex", code: "SNAPSHOT_VALIDATION_FAILED" }, 400, cors)
    }

    const snapshotValidation = documentSnapshotDataSchema.safeParse(body.data)
    if (!snapshotValidation.success) return json({ error: "Invalid V2 snapshot data", code: "SNAPSHOT_VALIDATION_FAILED" }, 400, cors)

    if (serializedSize(body.data) > MAX_SNAPSHOT_DATA) {
      return json({ error: "Snapshot data exceeds " + (MAX_SNAPSHOT_DATA / 1024 / 1024) + " MB limit", code: "SNAPSHOT_LIMIT_EXCEEDED" }, 400, cors)
    }

    const operationId = body.operationId
    const guarded = Boolean(sessionUser.actor) || operationId !== undefined
    if (guarded && !validOperationId(operationId)) {
      return json({ error: "A valid operationId is required", code: "INVALID_OPERATION_ID" }, 400, cors)
    }
    const expectedValue = body.expectedRevision
    const expectedRecord = expectedValue && typeof expectedValue === "object" && !Array.isArray(expectedValue)
      ? expectedValue as Record<string, unknown>
      : null
    if (guarded && (!expectedRecord || typeof expectedRecord.revision !== "string"
      || !/^sha256:[a-f0-9]{64}$/.test(expectedRecord.revision)
      || !Number.isSafeInteger(expectedRecord.serverVersion) || Number(expectedRecord.serverVersion) <= 0)) {
      return json({ error: "A valid cloud expectedRevision is required", code: "INVALID_REVISION" }, 400, cors)
    }
    const reason = typeof label === "string" ? label : ""
    const expectedRevision = guarded ? {
      revision: expectedRecord?.revision as string,
      serverVersion: expectedRecord?.serverVersion as number,
    } : null
    const requestHash = guarded ? await digest({ documentId: draftId, expectedRevision, reason }) : undefined
    if (guarded && (typeof body.requestHash !== "string" || body.requestHash !== requestHash)) {
      return json({ error: "requestHash does not match the guarded snapshot request", code: "REQUEST_HASH_MISMATCH" }, 400, cors)
    }

    const resourceId = `history.snapshot:${draftId}`
    if (guarded && operationId && requestHash) {
      const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
      if (receipt.kind === "reused") return json({ error: "operationId was already used with different snapshot arguments", code: "OPERATION_ID_REUSED" }, 409, cors)
      if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
    }

    const draft = await env.DB.prepare(
      "SELECT document_version, version, object_key FROM drafts WHERE id = ? AND user_id = ?",
    ).bind(draftId, userId).first<{ document_version: number; version: number; object_key: string }>()
    if (!draft || draft.document_version !== 2) return json({ error: "V2 document not found" }, 404, cors)

    let snapshotData = snapshotValidation.data
    if (guarded && expectedRevision) {
      if (!env.DATA_BUCKET) return json({ error: "Document storage is unavailable", code: "STORAGE_UNAVAILABLE" }, 503, cors)
      const object = await env.DATA_BUCKET.get(draft.object_key)
      if (!object) return json({ error: "V2 document object not found", code: "DOCUMENT_UNAVAILABLE" }, 503, cors)
      const document = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(await object.json<unknown>())
      if (!document.success) return json({ error: "Stored V2 document failed validation", code: "DOCUMENT_INVALID" }, 500, cors)
      const revision = await documentRevision(document.data)
      if (draft.version !== expectedRevision.serverVersion || revision !== expectedRevision.revision) {
        return json({ error: "Document changed; read it before creating history", code: "STALE_REVISION" }, 409, cors)
      }
      const persistedData = {
        content: document.data.content,
        title: document.data.title,
        publishing: document.data.publishing,
        variables: document.data.variables,
      }
      if (canonicalJson(snapshotValidation.data) !== canonicalJson(persistedData)) {
        return json({ error: "Snapshot data must match the current document", code: "SNAPSHOT_REVISION_MISMATCH" }, 409, cors)
      }
      snapshotData = persistedData
    }

    const now = Date.now()
    const type = body.type === "manual_save" ? "manual_save" : "auto_save"
    const result = {
      success: true,
      id: body.id,
      ...(guarded && operationId && requestHash && expectedRevision
        ? { operationId, requestHash, revision: expectedRevision.revision, serverVersion: expectedRevision.serverVersion, replayed: false }
        : {}),
    }
    const write = guarded && expectedRevision
      ? env.DB.prepare(`INSERT INTO version_snapshots (id, user_id, draft_id, timestamp, title, node_count, type,
          agent_session_id, agent_turn_index, parent_snapshot_id, label, data, created_at, request_hash)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM drafts
        WHERE id = ? AND user_id = ? AND document_version = 2 AND version = ? AND object_key = ?
        ON CONFLICT (user_id, id) DO NOTHING`)
        .bind(body.id, userId, draftId, now, snapshotData.title, snapshotData.content.length, type,
          agentSessionId || null, typeof agentTurnIndex === "number" ? agentTurnIndex : null,
          parentSnapshotId || null, label || null, JSON.stringify(snapshotData), now, requestHash,
          draftId, userId, expectedRevision.serverVersion, draft.object_key)
      : env.DB.prepare(`INSERT INTO version_snapshots (id, user_id, draft_id, timestamp, title, node_count, type,
          agent_session_id, agent_turn_index, parent_snapshot_id, label, data, created_at, request_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
        ON CONFLICT (user_id, id) DO NOTHING`)
        .bind(body.id, userId, draftId, now, snapshotData.title, snapshotData.content.length, type,
          agentSessionId || null, typeof agentTurnIndex === "number" ? agentTurnIndex : null,
          parentSnapshotId || null, label || null, JSON.stringify(snapshotData), now)
    const actor = sessionUser.actor ?? { type: "user" as const, userId, name: sessionUser.user.name ?? undefined }
    const statements: D1PreparedStatement[] = [write]
    if (guarded && operationId && requestHash && expectedRevision) {
      statements.push(mutationReceiptStatement(env.DB, {
        userId,
        resourceId,
        operationId,
        requestHash,
        resultJson: JSON.stringify(result),
        createdAt: now,
      }))
    }
    statements.push(changeEventStatement(env.DB, {
      userId,
      draftId,
      type: "history.snapshot_created",
      occurredAt: now,
      actor,
      payload: { snapshotId: body.id, ...(guarded && operationId ? { operationId } : {}) },
      onlyIfDraftExists: true,
      onlyIfPreviousStatementChanged: true,
    }))
    statements.push(env.DB.prepare(
      `DELETE FROM version_snapshots
       WHERE user_id = ? AND draft_id = ?
         AND id NOT IN (
           SELECT id FROM (
             SELECT id FROM version_snapshots
             WHERE user_id = ? AND draft_id = ?
             ORDER BY timestamp DESC, created_at DESC, id DESC
             LIMIT ?
           )
         )`,
    ).bind(userId, draftId, userId, draftId, MAX_SNAPSHOTS_PER_DRAFT))
    const batch = await env.DB.batch(statements)
    if ((batch[0]?.meta.changes ?? 0) === 0) {
      if (guarded && operationId && requestHash) {
        const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
        if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
        if (receipt.kind === "reused") return json({ error: "operationId was already used with different snapshot arguments", code: "OPERATION_ID_REUSED" }, 409, cors)
        const collision = await env.DB.prepare(
          "SELECT id FROM version_snapshots WHERE user_id = ? AND id = ?",
        ).bind(userId, body.id).first<{ id: string }>()
        if (collision) return json({ error: "Snapshot ids are immutable", code: "SNAPSHOT_ID_CONFLICT" }, 409, cors)
        return json({ error: "Document changed; read it before creating history", code: "STALE_REVISION" }, 409, cors)
      }
      const existing = await env.DB.prepare(
        "SELECT draft_id, data, type, label, agent_session_id, agent_turn_index, parent_snapshot_id FROM version_snapshots WHERE user_id = ? AND id = ?",
      ).bind(userId, body.id).first<SnapshotRow>()
      if (existing && existing.draft_id === draftId && canonicalJson(JSON.parse(existing.data)) === canonicalJson(snapshotData)
        && existing.type === type && existing.label === (label || null)
        && existing.agent_session_id === (agentSessionId || null)
        && existing.agent_turn_index === (typeof agentTurnIndex === "number" ? agentTurnIndex : null)
        && existing.parent_snapshot_id === (parentSnapshotId || null)) {
        return json({ success: true, id: body.id, replayed: true }, 200, cors)
      }
      return json({ error: "Snapshot ids are immutable", code: "SNAPSHOT_ID_CONFLICT" }, 409, cors)
    }

    logger.info("Snapshot saved", { draftId, snapshotId: body.id, nodeCount: snapshotData.content.length })
    return json(result, 200, cors)
  } catch (err) {
    logger.error("Failed to save snapshot", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export async function handleSnapshotDelete(
  request: Request,
  env: Env,
  rawDraftId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "snapshots")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  if (!rawDraftId) return json({ error: "Missing draft id" }, 400, cors)
  const draftId = decodePathSegment(rawDraftId)
  if (!draftId) return json({ error: "Invalid draft id" }, 400, cors)

  try {
    const parsed = await readJsonBody<{ id?: unknown }>(request, 10_000, cors)
    if (!parsed.ok) return parsed.response
    const snapshotId = parsed.body?.id
    if (typeof snapshotId !== "string" || snapshotId.length === 0 || snapshotId.length > MAX_SNAPSHOT_ID_LENGTH) {
      return json({ error: "A valid snapshot id is required" }, 400, cors)
    }

    await env.DB.batch([
      env.DB.prepare(
      "DELETE FROM version_snapshots WHERE user_id = ? AND id = ? AND draft_id = ?"
      ).bind(userId, snapshotId, draftId),
      changeEventStatement(env.DB, {
        userId,
        draftId,
        type: "history.snapshot_deleted",
        occurredAt: Date.now(),
        actor: sessionUser.actor ?? { type: "user", userId, name: sessionUser.user.name ?? undefined },
        payload: { snapshotId },
        onlyIfDraftExists: true,
        onlyIfPreviousStatementChanged: true,
      }),
    ])

    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete snapshot", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

/** Pages compatibility adapters for direct endpoint tests and local tooling. */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleSnapshotList(context.request, context.env, context.params.id as string | undefined, sessionUser, getLogger(context))
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleSnapshotSave(context.request, context.env, context.params.id as string | undefined, sessionUser, getLogger(context))
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleSnapshotDelete(context.request, context.env, context.params.id as string | undefined, sessionUser, getLogger(context))
}
