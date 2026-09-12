import { getSessionUser } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { getCorsHeaders } from "../utils/response"
import type { ApiEnv } from "../types/environment"
import { getLogger } from "../types/context"

type Env = ApiEnv

/**
 * Marks the signed-in user's account as having completed the onboarding tour.
 * Idempotent: the first completion timestamp is kept. Anonymous users have no
 * account and are rejected (their tour state lives in localStorage only).
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = getLogger(context)
  try {
    const { env, request } = context
    const cors = getCorsHeaders(request.headers.get("Origin"))

    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
    const { limited } = await isRateLimited(env.DB, ip, 10, 60, "auth")
    if (limited) {
      return new Response(JSON.stringify({ error: "Too many attempts" }), {
        status: 429,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const result = await getSessionUser(request, env)
    if (!result) {
      return new Response(JSON.stringify({ error: "Authentication required" }), {
        status: 401,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const now = Date.now()
    await env.DB.prepare(
      "UPDATE users SET onboarding_completed_at = COALESCE(onboarding_completed_at, ?), updated_at = ? WHERE id = ?"
    ).bind(now, now, result.user.id).run()

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err) {
    logger.error("auth/onboarding-complete failed", { error: err })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...getCorsHeaders(context.request.headers.get("Origin")) },
    })
  }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => new Response(null, {
  headers: getCorsHeaders(context.request.headers.get("Origin")),
})
