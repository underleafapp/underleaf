import { getSessionUser } from "../../../utils/auth"
import { getCorsHeaders } from "../../../utils/cors"
import { isRateLimited } from "../../../utils/rate-limit"
import type { Logger } from "../../../utils/logger"
import { normalizeAgentMessages } from "../../../../../src/types/agent-protocol"
import { getSessionTurn, recoverStaleAgentTurn } from "../../../agent/turns"

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
}

function json(value: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  })
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

/** Return durable turn state after a disconnected or interrupted SSE stream. */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const logger = context.data.logger as Logger
  const sessionId = typeof params.id === "string" ? params.id : ""
  const turnId = typeof params.turnId === "string" ? params.turnId : ""
  if (!sessionId || !turnId) return json({ error: "Invalid turn identity", code: "INVALID_TURN_ID" }, 400, cors)

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const rate = await isRateLimited(env.DB, ip, 60, 60, "api")
  if (rate.limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter: rate.retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(rate.retryAfter ?? 60), ...cors },
    })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }, 401, cors)
  const userId = sessionUser.user.id

  try {
    let turn = await getSessionTurn(env.DB, userId, sessionId, turnId)
    if (!turn) return json({ error: "Turn not found", code: "TURN_NOT_FOUND" }, 404, cors)
    if (turn.status === "running" && turn.leaseExpiresAt !== undefined && turn.leaseExpiresAt <= Date.now()) {
      await recoverStaleAgentTurn(env.DB, userId, sessionId, turnId).catch(() => false)
      turn = await getSessionTurn(env.DB, userId, sessionId, turnId) ?? turn
    }
    const row = await env.DB.prepare(
      "SELECT draft_id, messages FROM chat_sessions WHERE user_id = ? AND id = ?",
    ).bind(userId, sessionId).first<{ draft_id?: string | null; messages?: string }>()
    if (!row) return json({ error: "Session not found", code: "SESSION_NOT_FOUND" }, 404, cors)
    let messages: unknown = []
    try { messages = row.messages ? JSON.parse(row.messages) : [] } catch { messages = [] }
    return json({
      protocolVersion: 2,
      sessionId,
      turnId,
      turn,
      draftId: row.draft_id ?? undefined,
      messages: normalizeAgentMessages(messages),
    }, 200, cors)
  } catch (error) {
    logger.error("Failed to load agent turn recovery state", { error, userId, sessionId, turnId })
    return json({ error: "Unable to load turn state", code: "TURN_STATE_UNAVAILABLE" }, 503, cors)
  }
}
