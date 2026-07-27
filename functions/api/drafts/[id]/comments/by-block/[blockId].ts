import { getSessionUser } from "../../../../utils/auth"
import { getCorsHeaders, json } from "../../../../utils/cors"
import { ensureDraftIndexed, requireDraftAccess } from "../../../../utils/permissions"
import { isRateLimited } from "../../../../utils/rate-limit"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "comments")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  const blockId = params.blockId as string
  if (!draftId || !blockId) return json({ error: "Missing draft or block id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) return json({ error: "Draft not found" }, 404, cors)

  const { allowed } = await requireDraftAccess(env.DB, draftId, userId, "edit", xUserId)
  if (!allowed) return json({ error: "You do not have permission to delete comments on this draft" }, 403, cors)

  try {
    await env.DB.prepare(
      "DELETE FROM draft_comments WHERE draft_id = ? AND block_id = ?"
    ).bind(draftId, blockId).run()

    return json({ success: true }, 200, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}
