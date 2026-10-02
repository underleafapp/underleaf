import { getSessionUser, type User } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/response"
import { isRateLimited } from "../../../utils/rate-limit"
import { readJsonBody, serializedSize, MAX_SNAPSHOT_DATA, MAX_SNAPSHOTS_PER_DRAFT } from "../../../utils/limits"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA as documentSnapshotDataSchema } from "@underleaf/document-core/schema"
import type { ApiEnv } from "../../../types/environment"
import { getLogger } from "../../../types/context"
import type { Logger } from "../../../utils/logger"
import { decodePathSegment } from "../../../utils/request"
import { canonicalJson } from "../../../utils/canonical-json"

type Env = ApiEnv

const MAX_SNAPSHOT_ID_LENGTH = 128
const MAX_SNAPSHOT_LABEL_LENGTH = 500
const MAX_AGENT_SESSION_ID_LENGTH = 128

type SessionUser = { user: User }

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
              agent_session_id, agent_turn_index, parent_snapshot_id, label, data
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
    const draft = await env.DB.prepare(
      "SELECT document_version FROM drafts WHERE id = ? AND user_id = ?"
    ).bind(draftId, userId).first<{ document_version: number }>()
    if (!draft || draft.document_version !== 2) return json({ error: "V2 document not found" }, 404, cors)

    const parsed = await readJsonBody<Record<string, unknown>>(request, MAX_SNAPSHOT_DATA + 64 * 1024, cors)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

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

    const now = Date.now()

    const write = await env.DB.prepare(
      `INSERT INTO version_snapshots (id, user_id, draft_id, timestamp, title, node_count, type,
        agent_session_id, agent_turn_index, parent_snapshot_id, label, data, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, id) DO NOTHING`
    ).bind(
      body.id,
      userId,
      draftId,
      now,
      snapshotValidation.data.title,
      snapshotValidation.data.content.length,
      body.type === "manual_save" ? "manual_save" : "auto_save",
      agentSessionId || null,
      typeof agentTurnIndex === "number" ? agentTurnIndex : null,
      parentSnapshotId || null,
      label || null,
      JSON.stringify(snapshotValidation.data),
      now,
    ).run()
    // The historical schema uses (user_id, id) as its primary key. The
    // conflict predicate above makes a cross-draft reuse a no-op instead of
    // mutating the other draft; check whether it belongs to the current draft
    // to allow idempotent retries without returning a false 409 conflict.
    const changes = (write as { meta?: { changes?: number } }).meta?.changes
    if (changes === 0) {
      const existing = await env.DB.prepare(
        "SELECT draft_id, data, type, label, agent_session_id, agent_turn_index, parent_snapshot_id FROM version_snapshots WHERE user_id = ? AND id = ?",
      ).bind(userId, body.id).first<SnapshotRow>()
      if (existing && existing.draft_id === draftId && canonicalJson(JSON.parse(existing.data)) === canonicalJson(snapshotValidation.data)
        && existing.type === (body.type === "manual_save" ? "manual_save" : "auto_save")
        && existing.label === (label || null) && existing.agent_session_id === (agentSessionId || null)
        && existing.agent_turn_index === (typeof agentTurnIndex === "number" ? agentTurnIndex : null)
        && existing.parent_snapshot_id === (parentSnapshotId || null)) {
        return json({ success: true, id: body.id, replayed: true }, 200, cors)
      }
      return json({ error: "Snapshot ids are immutable", code: "SNAPSHOT_ID_CONFLICT" }, 409, cors)
    }

    // Prune old snapshots so a single draft can never accumulate unbounded rows
    await env.DB.prepare(
      `DELETE FROM version_snapshots
       WHERE user_id = ? AND draft_id = ?
         AND id NOT IN (
           SELECT id FROM (
             SELECT id FROM version_snapshots
             WHERE user_id = ? AND draft_id = ?
             ORDER BY timestamp DESC, created_at DESC, id DESC
             LIMIT ?
           )
         )`
    ).bind(userId, draftId, userId, draftId, MAX_SNAPSHOTS_PER_DRAFT).run()

    logger.info("Snapshot saved", { draftId, snapshotId: body.id, nodeCount: snapshotValidation.data.content.length })
    return json({ success: true, id: body.id }, 200, cors)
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

    await env.DB.prepare(
      "DELETE FROM version_snapshots WHERE user_id = ? AND id = ? AND draft_id = ?"
    ).bind(userId, snapshotId, draftId).run()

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
