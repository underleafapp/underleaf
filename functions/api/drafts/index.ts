import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { deleteDraftResource } from "../utils/drafts"
import { isRateLimited } from "../utils/rate-limit"
import { sanitizeInt } from "../utils/limits"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

const MAX_BATCH_DELETE = 100
const MAX_DRAFT_LIST = 100

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "draft-list")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  try {
    const url = new URL(request.url)
    const offset = sanitizeInt(url.searchParams.get("offset"), 0, 10_000)
    const rows = await env.DB.prepare(
      "SELECT id, title, updated_at, block_count, version FROM drafts WHERE user_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?"
    ).bind(userId, MAX_DRAFT_LIST, offset).all<{ id: string; title: string; updated_at: number; block_count: number; version: number }>()

    const drafts = (rows.results ?? []).map(r => ({
      id: r.id,
      title: r.title,
      updatedAt: r.updated_at,
      blockCount: r.block_count,
      version: r.version ?? 1,
    }))

    return json({ drafts }, 200, cors)
  } catch (err) {
    logger.error("Failed to list drafts", { error: err instanceof Error ? err.message : String(err) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 10, 60, "draft-batch-delete")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  let body: { ids?: unknown }
  try {
    body = await request.json() as { ids?: unknown }
  } catch {
    return json({ error: "Invalid JSON body" }, 400, cors)
  }

  const rawIds = body?.ids
  if (!Array.isArray(rawIds)) return json({ error: "Missing ids" }, 400, cors)

  const ids = [...new Set(rawIds.filter((id): id is string => typeof id === "string" && id.length > 0))]
  if (ids.length === 0) return json({ error: "Missing ids" }, 400, cors)
  if (ids.length > MAX_BATCH_DELETE) {
    return json({ error: `Too many ids (max ${MAX_BATCH_DELETE})` }, 400, cors)
  }

  try {
    let deleted = 0
    for (const id of ids) {
      const status = await deleteDraftResource(env.DB, env.RELEASES_BUCKET, id, userId, xUserId)
      if (status === "ok") deleted += 1
    }
    return json({ success: true, deleted }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete drafts", { error: err instanceof Error ? err.message : String(err) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
