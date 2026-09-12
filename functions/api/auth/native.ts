import type { ApiHandler } from "../types/hono"
import { parseCookies, deleteSession } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { getCorsHeaders, json, problem } from "../utils/response"

/**
 * Native Hono implementations for the small auth endpoints.
 *
 * The Pages exports in this directory remain available to focused endpoint
 * tests, but production dispatch should not translate a Hono context back
 * into a Pages context just to call these simple handlers. Auth middleware
 * resolves the session once and exposes the principal here.
 */

export const me: ApiHandler = (c) => {
  const user = c.get("user")
  if (!user) {
    return json({ user: null }, 200, {
      "Cache-Control": "private, no-store",
      ...getCorsHeaders(c.req.header("Origin")),
    })
  }

  return json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatar_url: user.avatar_url,
      plan: user.plan,
      whitelisted: user.whitelisted,
      onboarding_completed_at: user.onboarding_completed_at,
    },
  }, 200, {
    "Cache-Control": "private, no-store",
    ...getCorsHeaders(c.req.header("Origin")),
  })
}

export const signout: ApiHandler = async (c) => {
  const cors = getCorsHeaders(c.req.header("Origin"))
  const db = c.env.DB
  if (!db) return problem("Database unavailable", 503, "DATABASE_UNAVAILABLE", cors)

  const ip = c.req.header("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(db, ip, 10, 60, "auth")
  if (limited) return json({ error: "Too many attempts" }, 429, cors)

  const sessionId = parseCookies(c.req.header("Cookie") ?? null)["__session"]
  if (sessionId) {
    try {
      await deleteSession(db, sessionId)
    } catch (error) {
      // Signout is idempotent. A failed cleanup must not keep the user signed
      // in at the client, so still clear the browser cookie below.
      c.get("logger").warn("auth/signout failed to delete session", { error })
    }
  }

  return json({ ok: true }, 200, {
    ...cors,
    "Set-Cookie": "__session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
  })
}

export const onboardingComplete: ApiHandler = async (c) => {
  const cors = getCorsHeaders(c.req.header("Origin"))
  const db = c.env.DB
  if (!db) return problem("Database unavailable", 503, "DATABASE_UNAVAILABLE", cors)

  const ip = c.req.header("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(db, ip, 10, 60, "auth")
  if (limited) return json({ error: "Too many attempts" }, 429, cors)

  const user = c.get("user")
  if (!user) return json({ error: "Authentication required" }, 401, cors)

  try {
    const now = Date.now()
    await db.prepare(
      "UPDATE users SET onboarding_completed_at = COALESCE(onboarding_completed_at, ?), updated_at = ? WHERE id = ?",
    ).bind(now, now, user.id).run()
    return json({ ok: true }, 200, cors)
  } catch (error) {
    c.get("logger").error("auth/onboarding-complete failed", { error })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
