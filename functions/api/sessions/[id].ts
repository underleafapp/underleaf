import { isRateLimited } from "../utils/rate-limit"
import { getSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/cors"
import { readJsonBody, MAX_DRAFT_BODY, MAX_SESSION_NODES } from "../utils/limits"
import { documentContentSchema, publishingSchema, variableSchema } from "../utils/document-validation"
import { computeAgentDocumentDigest, validateAgentState } from "../agent/document"
import { normalizeAgentMessages } from "../../../src/types/agent-protocol"
import { getActiveSessionTurn } from "../agent/turns"
import type { Logger } from "../utils/logger"

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
}

function parseJsonArray(value: unknown): unknown[] {
  if (typeof value !== "string") return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") return {}
  try {
    const parsed = JSON.parse(value)
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch {
    return {}
  }
}

async function findSession(
  env: Env,
  userId: string,
  id: string,
): Promise<Record<string, unknown> | null> {
  const row = await env.DB.prepare(
    "SELECT * FROM chat_sessions WHERE user_id = ? AND id = ?"
  ).bind(userId, id).first<any>()
  if (!row) return null
  const now = Math.floor(Date.now() / 1000)

  const content = parseJsonArray(row.content)
  if (typeof row.content !== "string" || !documentContentSchema.safeParse(content).success) return null
  const publishing = parseJsonObject(row.publishing)
  if (typeof row.publishing !== "string" || !publishingSchema.safeParse(publishing).success) return null
  const variables = parseJsonArray(row.variables)
  if (typeof row.variables === "string" && !variableSchema.array().safeParse(variables).success) return null
  const state = validateAgentState({ content, title: row.title, publishing, variables })
  if (!state.success) return null

  return {
    id: row.id,
    revision: typeof row.revision === "number" ? row.revision : 1,
    draftId: row.draft_id,
    messages: normalizeAgentMessages(parseJsonArray(row.messages)),
    content: state.data.content,
    title: state.data.title,
    conversationTitle: typeof row.conversation_title === "string" && row.conversation_title.trim()
      ? row.conversation_title
      : undefined,
    publishing: state.data.publishing,
    variables: state.data.variables,
    documentRevision: row.document_revision ?? undefined,
    documentCloudVersion: row.document_cloud_version ?? undefined,
    documentDigest: row.document_digest ?? undefined,
    status: row.status,
    updatedAt: row.updated_at * 1000,
    activeTurnId: typeof row.active_turn_id === "string" ? row.active_turn_id : undefined,
    activeTurnStatus: row.active_turn_status ?? undefined,
    activeTurnErrorCode: row.active_turn_error_code ?? undefined,
    activeTurnErrorMessage: row.active_turn_error_message ?? undefined,
    activeTurnUpdatedAt: typeof row.active_turn_updated_at === "number" ? row.active_turn_updated_at * 1000 : undefined,
    continuationAvailable: row.agent_continuation_count < 1
      && typeof row.agent_continuation_token === "string"
      && typeof row.agent_continuation_expires_at === "number"
      && row.agent_continuation_expires_at > now
      && (!row.agent_continuation_claimed_until || row.agent_continuation_claimed_until <= now),
    continuationReason: row.agent_continuation_reason ?? undefined,
    continuationToken: row.agent_continuation_count < 1
      && typeof row.agent_continuation_token === "string"
      && typeof row.agent_continuation_expires_at === "number"
      && row.agent_continuation_expires_at > now
      && (!row.agent_continuation_claimed_until || row.agent_continuation_claimed_until <= now)
      ? row.agent_continuation_token
      : undefined,
    // Canonical v2 names. Keep the legacy aliases above during the additive
    // rollout so older clients can still restore continuation state.
    agentContinuationToken: row.agent_continuation_count < 1
      && typeof row.agent_continuation_token === "string"
      && typeof row.agent_continuation_expires_at === "number"
      && row.agent_continuation_expires_at > now
      && (!row.agent_continuation_claimed_until || row.agent_continuation_claimed_until <= now)
      ? row.agent_continuation_token
      : undefined,
    agentContinuationReason: row.agent_continuation_reason ?? undefined,
  }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  const id = params.id as string

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return new Response(JSON.stringify({ error: "Authentication required" }), { status: 401, headers: { "Content-Type": "application/json", ...cors } })
  const userId = sessionUser.user.id

  try {
    const found = await findSession(env, userId, id)
    if (!found) {
      return new Response(JSON.stringify({ error: "Session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    return new Response(JSON.stringify(found), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to load session", { error: err })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  const id = params.id as string

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return new Response(JSON.stringify({ error: "Authentication required" }), { status: 401, headers: { "Content-Type": "application/json", ...cors } })
  const userId = sessionUser.user.id

  try {
    const found = await findSession(env, userId, id)
    if (!found) {
      return new Response(JSON.stringify({ error: "Session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    const activeTurn = await getActiveSessionTurn(env.DB, userId, id)
    if (activeTurn) {
      return new Response(JSON.stringify({
        error: "Session has an active agent turn",
        code: "SESSION_BUSY",
        turnId: activeTurn.turnId,
        status: activeTurn.status,
      }), {
        status: 409,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    await env.DB.prepare("DELETE FROM chat_sessions WHERE user_id = ? AND id = ?")
      .bind(userId, id).run()
    logger.info("Session deleted", { sessionId: id, userId })
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to delete session", { error: err })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  const id = params.id as string

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return new Response(JSON.stringify({ error: "Authentication required" }), { status: 401, headers: { "Content-Type": "application/json", ...cors } })
  const userId = sessionUser.user.id

  try {
    const parsed = await readJsonBody<unknown>(request, MAX_DRAFT_BODY)
    if (!parsed.ok) return parsed.response
    if (parsed.body === null || typeof parsed.body !== "object" || Array.isArray(parsed.body)) {
      return new Response(JSON.stringify({ error: "Invalid request body" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    const body = parsed.body as { title?: unknown; content?: unknown; publishing?: unknown; variables?: unknown; status?: unknown; revision?: unknown }

    const rawRevision = body.revision ?? request.headers.get("If-Match")?.replace(/^W\//, "").replace(/^\"|\"$/g, "")
    const expectedRevision = typeof rawRevision === "number"
      ? rawRevision
      : typeof rawRevision === "string" && /^\d+$/.test(rawRevision) ? Number(rawRevision) : null
    if (expectedRevision === null || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
      return new Response(JSON.stringify({ error: "A valid session revision is required", code: "REVISION_REQUIRED" }), {
        status: 428,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    if (Array.isArray(body.content) && body.content.length > MAX_SESSION_NODES) {
      return new Response(JSON.stringify({ error: `Content array exceeds ${MAX_SESSION_NODES} item limit` }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const row = await env.DB.prepare(
      "SELECT * FROM chat_sessions WHERE user_id = ? AND id = ?"
    ).bind(userId, id).first<any>()

    if (!row) {
      return new Response(JSON.stringify({ error: "Session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const activeTurn = await getActiveSessionTurn(env.DB, userId, id)
    if (activeTurn) {
      return new Response(JSON.stringify({
        error: "Session has an active agent turn",
        code: "SESSION_BUSY",
        turnId: activeTurn.turnId,
        status: activeTurn.status,
      }), {
        status: 409,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const nowUnix = Math.floor(Date.now() / 1000)
    const title = typeof body.title === "string" && body.title ? body.title.trim() : row.title
    const contentValues = Array.isArray(body.content) ? body.content : parseJsonArray(row.content)
    if (!documentContentSchema.safeParse(contentValues).success) return new Response(JSON.stringify({ error: "Invalid Plate content" }), { status: 400, headers: { "Content-Type": "application/json", ...cors } })
    const publishingValues = body.publishing !== null && typeof body.publishing === "object" && !Array.isArray(body.publishing)
      ? body.publishing as Record<string, unknown>
      : parseJsonObject(row.publishing)
    if (!publishingSchema.safeParse(publishingValues).success) return new Response(JSON.stringify({ error: "Invalid publishing settings" }), { status: 400, headers: { "Content-Type": "application/json", ...cors } })
    const variablesValues = body.variables !== undefined ? body.variables : parseJsonArray(row.variables)
    if (!variableSchema.array().safeParse(variablesValues).success) return new Response(JSON.stringify({ error: "Invalid document variables" }), { status: 400, headers: { "Content-Type": "application/json", ...cors } })
    const state = validateAgentState({ content: contentValues, title, publishing: publishingValues, variables: variablesValues })
    if (!state.success) return new Response(JSON.stringify({ error: state.message }), { status: 400, headers: { "Content-Type": "application/json", ...cors } })
    const content = JSON.stringify(state.data.content)
    const publishing = JSON.stringify(state.data.publishing)
    const variables = JSON.stringify(state.data.variables)
    const documentDigest = computeAgentDocumentDigest(state.data)
    const status = typeof body.status === "string" && body.status ? body.status : row.status

    const update = await env.DB.prepare(
      `UPDATE chat_sessions SET title = ?, content = ?, publishing = ?, variables = ?, document_digest = ?, status = ?, updated_at = ?, revision = revision + 1
       WHERE user_id = ? AND id = ? AND revision = ?`
    ).bind(state.data.title, content, publishing, variables, documentDigest, status, nowUnix, userId, id, expectedRevision).run()
    const changes = (update as { meta?: { changes?: number } }).meta?.changes
    if (changes === 0) {
      const current = await env.DB.prepare(
        "SELECT revision FROM chat_sessions WHERE user_id = ? AND id = ?",
      ).bind(userId, id).first<{ revision: number }>()
      return new Response(JSON.stringify({
        error: "Session was modified by someone else",
        code: "REVISION_CONFLICT",
        currentRevision: current?.revision ?? null,
      }), {
        status: 409,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    logger.info("Session updated", { sessionId: id, userId })

    const updated = {
      id: row.id,
      revision: expectedRevision + 1,
      draftId: row.draft_id,
      title: state.data.title,
      content: state.data.content,
      publishing: state.data.publishing,
      variables: state.data.variables,
      documentDigest,
      status,
      updatedAt: nowUnix * 1000,
    }
    return new Response(JSON.stringify(updated), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to update session", { error: err })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}
