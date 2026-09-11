import { isRateLimited } from "../utils/rate-limit"
import { getContextSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/cors"
import { json, problem, rateLimited } from "../utils/response"
import { parseQuery, sessionListQuerySchema } from "../utils/request-schemas"
import type { SessionApiEnv } from "../types/environment"
import { getLogger, type ApiFunction } from "../types/context"

type Env = SessionApiEnv

interface SessionListItem {
  id: string
  title: string
  updatedAt: number
  draftId?: string
}

export const onRequestOptions: ApiFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: ApiFunction<Env> = async (context) => {
  const logger = getLogger(context)
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
  if (limited) {
    return rateLimited(retryAfter, cors)
  }

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED", cors)
  const userId = sessionUser.user.id

  try {
    const url = new URL(request.url)
    const parsedQuery = parseQuery(url.searchParams, sessionListQuerySchema)
    if (!parsedQuery.success) {
      return problem("Invalid session list query", 400, "INVALID_REQUEST", cors, parsedQuery.error.issues)
    }
    const { limit, offset, draftId } = parsedQuery.data

    const query = draftId
      ? "SELECT id, conversation_title AS title, updated_at, draft_id FROM chat_sessions_v3 WHERE user_id = ? AND draft_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?"
      : "SELECT id, conversation_title AS title, updated_at, draft_id FROM chat_sessions_v3 WHERE user_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?"
    const bindings = draftId ? [userId, draftId, limit, offset] : [userId, limit, offset]

    const rows = await env.DB.prepare(query).bind(...bindings).all<SessionListRow>()

    const sessions: SessionListItem[] = (rows.results ?? []).map((r) => ({
      id: r.id,
      title: (typeof r.title === "string" && r.title.trim()) ? r.title.trim() : "Untitled Session",
      updatedAt: r.updated_at * 1000,
      ...(r.draft_id ? { draftId: r.draft_id } : {}),
    }))

    return json(sessions, 200, cors)
  } catch (err: unknown) {
    logger.error("Failed to list sessions", { error: err })
    return problem("Internal server error", 500, "INTERNAL_ERROR", cors)
  }
}

interface SessionListRow {
  id: string
  title: string | null
  updated_at: number
  draft_id: string | null
}
