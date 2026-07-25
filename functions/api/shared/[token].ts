import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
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

  const token = params.token as string
  if (!token) return json({ error: "Missing share token" }, 400, cors)

  try {
    const share = await env.DB.prepare(
      `SELECT s.draft_id, s.permission, s.owner_id, u.name as owner_name, u.email as owner_email, u.avatar_url as owner_avatar_url
       FROM draft_shares s
       JOIN drafts d ON s.draft_id = d.id
       LEFT JOIN users u ON s.owner_id = u.id
       WHERE s.token = ? AND s.shared_with_user_id IS NULL
       AND (s.expires_at IS NULL OR s.expires_at > unixepoch())`
    ).bind(token).first<{
      draft_id: string; permission: string; owner_id: string
      owner_name: string | null; owner_email: string | null; owner_avatar_url: string | null
    }>()

    if (!share) return json({ error: "Share link not found or expired" }, 404, cors)

    return json({
      draftId: share.draft_id,
      permission: share.permission,
      owner: {
        id: share.owner_id,
        name: share.owner_name,
        email: share.owner_email,
        avatarUrl: share.owner_avatar_url,
      },
    }, 200, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}
