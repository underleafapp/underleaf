import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import type { Logger } from "../utils/logger"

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
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "drafts")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  try {
    const rows = await env.DB.prepare(
      "SELECT id, title, updated_at, block_count, version FROM drafts WHERE user_id = ? ORDER BY updated_at DESC"
    ).bind(userId).all<{ id: string; title: string; updated_at: number; block_count: number; version: number }>()

    const drafts = (rows.results ?? []).map(r => ({
      id: r.id,
      title: r.title,
      updatedAt: r.updated_at,
      blockCount: r.block_count,
      version: r.version ?? 1,
    }))

    const sharedRows = await env.DB.prepare(
      `SELECT d.id, d.title, d.updated_at, d.block_count, d.version, s.permission,
              u.name as owner_name, u.email as owner_email, u.avatar_url as owner_avatar_url
       FROM draft_shares s
       JOIN drafts d ON s.draft_id = d.id
       LEFT JOIN users u ON d.user_id = u.id
       WHERE s.shared_with_user_id = ? AND (s.expires_at IS NULL OR s.expires_at > unixepoch())
       ORDER BY d.updated_at DESC`
    ).bind(userId).all<{
      id: string; title: string; updated_at: number; block_count: number; version: number
      permission: string; owner_name: string | null; owner_email: string | null; owner_avatar_url: string | null
    }>()

    const sharedWithMe = (sharedRows.results ?? []).map(r => ({
      id: r.id,
      title: r.title,
      updatedAt: r.updated_at,
      blockCount: r.block_count,
      version: r.version ?? 1,
      permission: r.permission,
      owner: {
        name: r.owner_name,
        email: r.owner_email,
        avatarUrl: r.owner_avatar_url,
      },
    }))

    return json({ drafts, sharedWithMe }, 200, cors)
  } catch (err) {
    logger.error("Failed to list drafts", { error: err instanceof Error ? err.message : String(err) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}