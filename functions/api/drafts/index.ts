import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import type { Logger } from "../utils/logger"

interface DraftRow {
  id: string
  user_id: string
  title: string
  updated_at: number
  block_count: number
  selected_id: string | null
  pdf_options: string
  template: string | null
  agent_session_id: string | null
  created_at: number
}

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.AGENT_SESSIONS, ip, 60, 60, "drafts")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  try {
    const rows = await env.DB.prepare(
      "SELECT id, title, updated_at, block_count FROM drafts WHERE user_id = ? ORDER BY updated_at DESC"
    ).bind(userId).all<{ id: string; title: string; updated_at: number; block_count: number }>()

    const drafts = (rows.results ?? []).map(r => ({
      id: r.id,
      title: r.title,
      updatedAt: r.updated_at,
      blockCount: r.block_count,
    }))

    return json({ drafts }, 200, cors)
  } catch (err) {
    logger.error("Failed to list drafts", { error: err instanceof Error ? err.message : String(err) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}