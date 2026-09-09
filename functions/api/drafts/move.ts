import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import { readJsonBody } from "../utils/limits"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  DATA_BUCKET: R2Bucket
}

const MAX_BATCH_MOVE = 100

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "drafts-move")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  try {
    const parsed = await readJsonBody<Record<string, unknown>>(request, 10_000, cors)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    const rawDraftIds = Array.isArray(body.draftIds) ? body.draftIds : (typeof body.draftId === "string" ? [body.draftId] : [])
    const draftIds = [...new Set(rawDraftIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))]

    if (draftIds.length === 0) {
      return json({ error: "Missing draftIds" }, 400, cors)
    }
    if (draftIds.length > MAX_BATCH_MOVE) return json({ error: `Too many draftIds (max ${MAX_BATCH_MOVE})` }, 400, cors)

    const rawFolderId = body.folderId !== undefined ? body.folderId : body.folder_id
    const targetFolderId = typeof rawFolderId === "string" && rawFolderId.trim() ? rawFolderId.trim() : null

    // If a destination folder is provided, verify it exists and belongs to user
    if (targetFolderId !== null) {
      const folderRow = await env.DB.prepare(
        "SELECT id, user_id FROM folders WHERE id = ?"
      ).bind(targetFolderId).first<{ id: string; user_id: string }>()

      if (!folderRow || folderRow.user_id !== userId) {
        return json({ error: "Target folder not found" }, 404, cors)
      }
    }

    const placeholders = draftIds.map(() => "?").join(",")
    const owned = await env.DB.prepare(
      `SELECT id FROM drafts WHERE user_id = ? AND document_version = 2 AND id IN (${placeholders})`,
    ).bind(userId, ...draftIds).all<{ id: string }>()
    if ((owned.results?.length ?? 0) !== draftIds.length) return json({ error: "One or more documents were not found" }, 404, cors)
    await env.DB.prepare(
      `UPDATE drafts SET folder_id = ? WHERE user_id = ? AND document_version = 2 AND id IN (${placeholders})`,
    ).bind(targetFolderId, userId, ...draftIds).run()

    return json({ success: true, moved: draftIds.length, folderId: targetFolderId }, 200, cors)
  } catch (err) {
    logger.error("Failed to move drafts", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
