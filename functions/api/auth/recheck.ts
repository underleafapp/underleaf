import { getSessionUser } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { sendWelcomeEmail } from "../utils/email"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  RESEND_API_KEY?: string
  FRONTEND_URL?: string
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  try {
    const { env, request } = context

    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
    const { limited } = await isRateLimited(env.DB, ip, 10, 60, "auth")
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

    const { user } = result

    if (user.whitelisted === 1) {
      return new Response(JSON.stringify({ updated: false, access_granted: true }), {
        headers: { "Content-Type": "application/json" },
      })
    }

    if (!user.email) {
      return new Response(JSON.stringify({ updated: false, access_granted: false }), {
        headers: { "Content-Type": "application/json" },
      })
    }

    const email = user.email.toLowerCase().trim()
    const waitlistEntry = await env.DB.prepare(
      "SELECT id, pre_approved FROM waitlist WHERE email = ?"
    ).bind(email).first<{ id: string; pre_approved: number }>()

    if (!waitlistEntry || waitlistEntry.pre_approved !== 1) {
      return new Response(JSON.stringify({ updated: false, access_granted: false }), {
        headers: { "Content-Type": "application/json" },
      })
    }

    const now = Date.now()

    await env.DB.prepare(
      "UPDATE users SET whitelisted = 1, updated_at = ? WHERE id = ?"
    ).bind(now, user.id).run()

    await env.DB.prepare(
      "DELETE FROM waitlist WHERE id = ?"
    ).bind(waitlistEntry.id).run()

    if (env.RESEND_API_KEY) {
      const frontendUrl = env.FRONTEND_URL || `${request.url.split("/").slice(0, 3).join("/")}`
      sendWelcomeEmail(
        env.RESEND_API_KEY,
        email,
        user.name,
        frontendUrl,
      ).catch((err: unknown) => {
        console.error("[recheck] welcome email failed:", err)
      })
    }

    return new Response(JSON.stringify({ updated: true, access_granted: true }), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    logger.error("auth/recheck failed", { error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    })
  }
}
