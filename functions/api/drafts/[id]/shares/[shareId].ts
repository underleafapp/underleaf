import { getSessionUser } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/cors"
import { ensureDraftIndexed } from "../../../utils/permissions"
import { isRateLimited } from "../../../utils/rate-limit"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "shares")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  const shareId = params.shareId as string
  if (!draftId || !shareId) return json({ error: "Missing draft or share id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) return json({ error: "Draft not found" }, 404, cors)
  if (ownerId !== userId && ownerId !== xUserId) {
    return json({ error: "Only the draft owner can manage shares" }, 403, cors)
  }

  try {
    const body = await request.json() as { permission?: string }
    const permission = body.permission
    if (permission && !["view", "comment", "edit"].includes(permission)) {
      return json({ error: "Invalid permission" }, 400, cors)
    }

    if (permission) {
      await env.DB.prepare(
        `UPDATE draft_shares SET permission = ?, updated_at = unixepoch() WHERE id = ? AND draft_id = ?`
      ).bind(permission, shareId, draftId).run()
    }

    return json({ success: true }, 200, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "shares")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  const shareId = params.shareId as string
  if (!draftId || !shareId) return json({ error: "Missing draft or share id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) return json({ error: "Draft not found" }, 404, cors)
  if (ownerId !== userId && ownerId !== xUserId) {
    return json({ error: "Only the draft owner can manage shares" }, 403, cors)
  }

  try {
    await env.DB.prepare(
      "DELETE FROM draft_shares WHERE id = ? AND draft_id = ?"
    ).bind(shareId, draftId).run()
    return json({ success: true }, 200, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}
