import { isRateLimited } from "../utils/rate-limit"
import { getContextSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/response"
import { MAX_DRAFT_BODY } from "../utils/limits"
import { parseJsonBody } from "../utils/request"
import { parseRouteParam, sessionIdSchema } from "../utils/request-schemas"
import { json, problem, rateLimited, unauthorized } from "../utils/response"
import { getSessionV3, deleteSessionV3 } from "../agent/session"
import { getSessionVisibleMessagesV3 } from "../agent/messages"
import { getActiveSessionTurn } from "../agent/turns"
import type { SessionApiEnv } from "../types/environment"
import { getLogger, type ApiFunction } from "../types/context"
import { z } from "zod"

type Env = SessionApiEnv

const sessionPatchSchema = z.object({
  title: z.string().trim().max(80).optional(),
  conversationTitle: z.string().trim().max(80).optional(),
}).refine((body) => Boolean(body.title || body.conversationTitle), {
  message: "A valid title or conversationTitle is required",
})

export const onRequestOptions: ApiFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: ApiFunction<Env> = async (context) => {
  const logger = getLogger(context)
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
  if (limited) {
    return rateLimited(retryAfter, cors)
  }

  const id = parseRouteParam(params, "id", sessionIdSchema)
  if (!id) return problem("Session ID is required", 400, "INVALID_SESSION_ID", cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return unauthorized(cors)
  const userId = sessionUser.user.id

  try {
    const session = await getSessionV3(env.DB, userId, id)
    if (!session) {
      return problem("Session not found", 404, "SESSION_NOT_FOUND", cors)
    }

    const [messages, activeTurn] = await Promise.all([
      getSessionVisibleMessagesV3(env.DB, userId, id),
      getActiveSessionTurn(env.DB, userId, id),
    ])

    const responseData = {
      id: session.id,
      draftId: session.draftId,
      conversationTitle: session.conversationTitle,
      title: session.conversationTitle,
      messages,
      activeTurnId: activeTurn?.turnId ?? session.activeTurnId ?? undefined,
      activeTurnStatus: activeTurn?.status ?? undefined,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    }

    return json(responseData, 200, cors)
  } catch (err: unknown) {
    console.error("[api/sessions/[id]] Failed to load session", { error: err, sessionId: id, userId })
    logger.error("Failed to load session", { error: err, sessionId: id, userId })
    return problem("Internal server error", 500, "INTERNAL_ERROR", cors)
  }
}

export const onRequestDelete: ApiFunction<Env> = async (context) => {
  const logger = getLogger(context)
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
  if (limited) {
    return rateLimited(retryAfter, cors)
  }

  const id = parseRouteParam(params, "id", sessionIdSchema)
  if (!id) return problem("Session ID is required", 400, "INVALID_SESSION_ID", cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return unauthorized(cors)
  const userId = sessionUser.user.id

  try {
    const result = await deleteSessionV3(env.DB, env.DATA_BUCKET, userId, id, logger)
    if (!result.ok) {
      if (result.code === "SESSION_NOT_FOUND") {
        return problem("Session not found", 404, "SESSION_NOT_FOUND", cors)
      }
      if (result.code === "SESSION_BUSY") {
        return problem("Session has an active agent turn", 409, "SESSION_BUSY", cors)
      }
      return problem("Failed to delete session", 500, "SESSION_DELETE_FAILED", cors)
    }

    logger.info("Session deleted", { sessionId: id, userId })
    return json({ ok: true }, 200, cors)
  } catch (err: unknown) {
    console.error("[api/sessions/[id]] Failed to delete session", { error: err, sessionId: id, userId })
    logger.error("Failed to delete session", { error: err, sessionId: id, userId })
    return problem("Internal server error", 500, "INTERNAL_ERROR", cors)
  }
}

export const onRequestPatch: ApiFunction<Env> = async (context) => {
  const logger = getLogger(context)
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
  if (limited) {
    return rateLimited(retryAfter, cors)
  }

  const id = parseRouteParam(params, "id", sessionIdSchema)
  if (!id) return problem("Session ID is required", 400, "INVALID_SESSION_ID", cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return unauthorized(cors)
  const userId = sessionUser.user.id

  try {
    const parsed = await parseJsonBody(request, sessionPatchSchema, MAX_DRAFT_BODY, cors)
    if (!parsed.ok) return parsed.response
    const body = parsed.data

    const title = body.title || body.conversationTitle
    if (!title) return problem("A valid title or conversationTitle is required", 400, "INVALID_REQUEST", cors)

    const cappedTitle = title.slice(0, 80)
    const result = await env.DB.prepare(
      "UPDATE chat_sessions_v3 SET conversation_title = ?, updated_at = unixepoch() WHERE user_id = ? AND id = ?",
    ).bind(cappedTitle, userId, id).run()

    const changes = (result as { meta?: { changes?: number } }).meta?.changes
    if (changes === 0) {
      return problem("Session not found", 404, "SESSION_NOT_FOUND", cors)
    }

    return json({ id, conversationTitle: cappedTitle, title: cappedTitle }, 200, cors)
  } catch (err: unknown) {
    console.error("[api/sessions/[id]] Failed to update session", { error: err, sessionId: id, userId })
    logger.error("Failed to update session", { error: err, sessionId: id, userId })
    return problem("Internal server error", 500, "INTERNAL_ERROR", cors)
  }
}
