import { getSessionUser } from "../../utils/auth"
import { getCorsHeaders, json } from "../../utils/cors"
import { isRateLimited } from "../../utils/rate-limit"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

function r2Key(userId: string, draftId: string): string {
  return `drafts/${userId}/${draftId}/draft.json`
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "shared")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const token = params.token as string
  if (!token) return json({ error: "Missing share token" }, 400, cors)

  try {
    const share = await env.DB.prepare(
      `SELECT s.draft_id, s.permission, s.owner_id, d.version
       FROM draft_shares s
       JOIN drafts d ON s.draft_id = d.id
       WHERE s.token = ? AND s.shared_with_user_id IS NULL
       AND (s.expires_at IS NULL OR s.expires_at > unixepoch())`
    ).bind(token).first<{ draft_id: string; permission: string; owner_id: string; version: number }>()

    if (!share) return json({ error: "Share link not found or expired" }, 404, cors)

    const obj = await env.RELEASES_BUCKET.get(r2Key(share.owner_id, share.draft_id))
    if (!obj) return json({ error: "Draft not found" }, 404, cors)

    const data = await obj.json() as Record<string, unknown>

    return json({
      ...data,
      _permission: share.permission,
      _sharedBy: share.owner_id,
      _version: share.version ?? 1,
    }, 200, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}
