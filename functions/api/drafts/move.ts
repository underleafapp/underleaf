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
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  try {
    const parsed = await readJsonBody<Record<string, unknown>>(request, 10_000)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    const rawDraftIds = Array.isArray(body.draftIds) ? body.draftIds : (typeof body.draftId === "string" ? [body.draftId] : [])
    const draftIds = [...new Set(rawDraftIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))]

    if (draftIds.length === 0) {
      return json({ error: "Missing draftIds" }, 400, cors)
    }

    const rawFolderId = body.folderId !== undefined ? body.folderId : body.folder_id
    const targetFolderId = typeof rawFolderId === "string" && rawFolderId.trim() ? rawFolderId.trim() : null

    // If a destination folder is provided, verify it exists and belongs to user
    if (targetFolderId !== null) {
      const folderRow = await env.DB.prepare(
        "SELECT id, user_id FROM folders WHERE id = ?"
      ).bind(targetFolderId).first<{ id: string; user_id: string }>()

      if (!folderRow || (folderRow.user_id !== userId && folderRow.user_id !== xUserId)) {
        return json({ error: "Target folder not found" }, 404, cors)
      }
    }

    // Update all matching drafts owned by the user
    let movedCount = 0
    for (const draftId of draftIds) {
      const result = await env.DB.prepare(
        "UPDATE drafts SET folder_id = ? WHERE id = ? AND (user_id = ? OR user_id = ?)"
      ).bind(targetFolderId, draftId, userId, xUserId).run()

      if (result.meta?.changes && result.meta.changes > 0) {
        movedCount += result.meta.changes
      }
    }

    return json({ success: true, moved: movedCount, folderId: targetFolderId }, 200, cors)
  } catch (err) {
    logger.error("Failed to move drafts", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
