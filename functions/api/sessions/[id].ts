import { isRateLimited } from "../utils/rate-limit"
import { getSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/cors"
import { readJsonBody, MAX_DRAFT_BODY } from "../utils/limits"
import { getSessionV3, deleteSessionV3 } from "../agent/session"
import { getSessionVisibleMessagesV3 } from "../agent/messages"
import { getActiveSessionTurn } from "../agent/turns"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  DATA_BUCKET?: R2Bucket
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data?.logger as Logger | undefined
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
  if (!id || typeof id !== "string") {
    return new Response(JSON.stringify({ error: "Session ID is required" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
  const userId = sessionUser.user.id

  try {
    const session = await getSessionV3(env.DB, userId, id)
    if (!session) {
      return new Response(JSON.stringify({ error: "Session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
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

    return new Response(JSON.stringify(responseData), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    console.error("[api/sessions/[id]] Failed to load session", { error: err, sessionId: id, userId })
    logger?.error("Failed to load session", { error: err, sessionId: id, userId })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data?.logger as Logger | undefined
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
  if (!id || typeof id !== "string") {
    return new Response(JSON.stringify({ error: "Session ID is required" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
  const userId = sessionUser.user.id

  try {
    const result = await deleteSessionV3(env.DB, env.DATA_BUCKET, userId, id, logger)
    if (!result.ok) {
      if (result.code === "SESSION_NOT_FOUND") {
        return new Response(JSON.stringify({ error: "Session not found" }), {
          status: 404,
          headers: { "Content-Type": "application/json", ...cors },
        })
      }
      if (result.code === "SESSION_BUSY") {
        return new Response(JSON.stringify({
          error: "Session has an active agent turn",
          code: "SESSION_BUSY",
        }), {
          status: 409,
          headers: { "Content-Type": "application/json", ...cors },
        })
      }
      return new Response(JSON.stringify({ error: "Failed to delete session" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    logger?.info("Session deleted", { sessionId: id, userId })
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    console.error("[api/sessions/[id]] Failed to delete session", { error: err, sessionId: id, userId })
    logger?.error("Failed to delete session", { error: err, sessionId: id, userId })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const logger = context.data?.logger as Logger | undefined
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
  if (!id || typeof id !== "string") {
    return new Response(JSON.stringify({ error: "Session ID is required" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
  const userId = sessionUser.user.id

  try {
    const parsed = await readJsonBody<Record<string, unknown>>(request, MAX_DRAFT_BODY, cors)
    if (!parsed.ok) return parsed.response
    const body = parsed.body ?? {}

    const title = typeof body.title === "string" && body.title.trim()
      ? body.title.trim()
      : typeof body.conversationTitle === "string" && body.conversationTitle.trim()
      ? body.conversationTitle.trim()
      : null

    if (!title) {
      return new Response(JSON.stringify({ error: "A valid title or conversationTitle is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const cappedTitle = title.slice(0, 80)
    const result = await env.DB.prepare(
      "UPDATE chat_sessions_v3 SET conversation_title = ?, updated_at = unixepoch() WHERE user_id = ? AND id = ?",
    ).bind(cappedTitle, userId, id).run()

    const changes = (result as { meta?: { changes?: number } }).meta?.changes
    if (changes === 0) {
      return new Response(JSON.stringify({ error: "Session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    return new Response(JSON.stringify({ id, conversationTitle: cappedTitle, title: cappedTitle }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    console.error("[api/sessions/[id]] Failed to update session", { error: err, sessionId: id, userId })
    logger?.error("Failed to update session", { error: err, sessionId: id, userId })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}
