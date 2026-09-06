import { isRateLimited } from "../utils/rate-limit"
import { getSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/cors"
import type { Logger } from "../utils/logger"

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
}

interface SessionListItem {
  id: string
  revision: number
  title: string
  updatedAt: number
  draftId?: string
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return new Response(JSON.stringify({ error: "Authentication required" }), { status: 401, headers: { "Content-Type": "application/json", ...cors } })
  const userId = sessionUser.user.id

  try {
    const url = new URL(request.url)
    const limitParam = parseInt(url.searchParams.get("limit") || "100", 10)
    const offsetParam = parseInt(url.searchParams.get("offset") || "0", 10)
    const limit = Math.min(Math.max(Number.isFinite(limitParam) ? limitParam : 100, 1), 500)
    const offset = Math.max(Number.isFinite(offsetParam) ? offsetParam : 0, 0)
    const draftId = url.searchParams.get("draftId")

    const query = draftId
      ? "SELECT id, COALESCE(conversation_title, title) AS title, updated_at, draft_id, revision FROM chat_sessions WHERE user_id = ? AND draft_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?"
      : "SELECT id, COALESCE(conversation_title, title) AS title, updated_at, draft_id, revision FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?"
    const bindings = draftId ? [userId, draftId, limit, offset] : [userId, limit, offset]

    const rows = await env.DB.prepare(query).bind(...bindings).all<any>()

    const sessions: SessionListItem[] = rows.results.map(r => ({
      id: r.id,
      revision: typeof r.revision === "number" ? r.revision : 1,
      title: r.title || "Untitled Session",
      updatedAt: r.updated_at * 1000,
      ...(r.draft_id ? { draftId: r.draft_id } : {}),
    }))

    return new Response(JSON.stringify(sessions), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to list sessions", { error: err })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}
