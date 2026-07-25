import { getSessionUser, expiredCookie } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { json } from "../utils/cors"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.AGENT_SESSIONS, ip, 1, 60, "delete-account")
  if (limited) {
    return json({ error: "Too many attempts" }, 429)
  }

  const result = await getSessionUser(request, env)
  if (!result) {
    return json({ error: "Authentication required" }, 401)
  }

  const user = result.user
  const now = Date.now()

  const current = await env.DB.prepare(
    "SELECT id, deleted_at FROM users WHERE id = ?"
  ).bind(user.id).first<{ id: string; deleted_at: number | null }>()

  if (!current || current.deleted_at != null) {
    return json({ error: "Account already deactivated" }, 409)
  }

  await env.DB.prepare("UPDATE users SET deleted_at = ?, updated_at = ? WHERE id = ?")
    .bind(now, now, user.id).run()

  await env.DB.prepare("UPDATE sessions SET deleted_at = ? WHERE user_id = ? AND deleted_at IS NULL")
    .bind(now, user.id).run()

  return json({ ok: true }, 200, {
    "Set-Cookie": expiredCookie,
  })
}

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  })
}
