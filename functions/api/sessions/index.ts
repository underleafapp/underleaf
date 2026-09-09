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
  title: string
  updatedAt: number
  draftId?: string
}

const MAX_SESSION_OFFSET = 10_000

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
    const limitParam = Number(url.searchParams.get("limit") || "100")
    const offsetParam = Number(url.searchParams.get("offset") || "0")
    const limit = Math.min(Math.max(Number.isFinite(limitParam) ? limitParam : 100, 1), 500)
    // OFFSET forces SQLite to walk and discard preceding rows. The client
    // never paginates this endpoint beyond its 500-session view, so cap a
    // caller-controlled offset to keep a cheap authenticated request from
    // becoming an unbounded D1 scan.
    const offset = Math.min(Math.max(Number.isFinite(offsetParam) ? Math.floor(offsetParam) : 0, 0), MAX_SESSION_OFFSET)
    const draftId = url.searchParams.get("draftId")

    const query = draftId
      ? "SELECT id, conversation_title AS title, updated_at, draft_id FROM chat_sessions_v3 WHERE user_id = ? AND draft_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?"
      : "SELECT id, conversation_title AS title, updated_at, draft_id FROM chat_sessions_v3 WHERE user_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?"
    const bindings = draftId ? [userId, draftId, limit, offset] : [userId, limit, offset]

    const rows = await env.DB.prepare(query).bind(...bindings).all<any>()

    const sessions: SessionListItem[] = (rows.results ?? []).map((r: any) => ({
      id: r.id,
      title: (typeof r.title === "string" && r.title.trim()) ? r.title.trim() : "Untitled Session",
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
