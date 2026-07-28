import { getSessionUser } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { sendWelcomeEmail } from "../utils/email"

interface Env {
  DB: D1Database
  RESEND_API_KEY: string
  FRONTEND_URL?: string
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 10, 60, "waitlist")
  if (limited) {
    return new Response(JSON.stringify({ error: "Too many attempts" }), {
      status: 429,
      headers: { "Content-Type": "application/json" },
    })
  }

  const result = await getSessionUser(request, env)
  if (!result) {
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    })
  }

  const body = await request.json() as { code?: string }
  if (!body.code) {
    return new Response(JSON.stringify({ error: "Invite code required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }

  const code = body.code.trim().toUpperCase()

  const invite = await env.DB.prepare(
    "SELECT id, owner_user_id, used_by_user_id FROM invite_codes WHERE code = ?"
  ).bind(code).first<{ id: string; owner_user_id: string; used_by_user_id: string | null }>()

  if (!invite) {
    return new Response(JSON.stringify({ error: "Invalid invite code" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    })
  }

  if (invite.used_by_user_id) {
    return new Response(JSON.stringify({ error: "Invite code already used" }), {
      status: 409,
      headers: { "Content-Type": "application/json" },
    })
  }

  const now = Date.now()

  await env.DB.prepare(
    "UPDATE invite_codes SET used_by_user_id = ?, used_by_email = ?, used_at = ? WHERE id = ?"
  ).bind(result.user.id, result.user.email, now, invite.id).run()

  await env.DB.prepare(
    "UPDATE users SET whitelisted = 1, invited_by = ? WHERE id = ?"
  ).bind(invite.owner_user_id, result.user.id).run()

  // Fire-and-forget welcome email — failure must not block redemption
  if (env.RESEND_API_KEY) {
    const frontendUrl = env.FRONTEND_URL || `https://${request.url.split("/")[2]}`
    sendWelcomeEmail(
      env.RESEND_API_KEY,
      result.user.email,
      result.user.name,
      frontendUrl,
    ).catch((err) => {
      console.error("[redeem] welcome email failed:", err)
    })
  }

  return new Response(JSON.stringify({ ok: true }), {
    headers: { "Content-Type": "application/json" },
  })
}
