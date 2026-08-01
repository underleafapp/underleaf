import { createSession } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { sendWelcomeEmail } from "../utils/email"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  GOOGLE_REDIRECT_URI: string
  FRONTEND_URL?: string
  RESEND_API_KEY?: string
}

const AUTH_STATE_PREFIX = "auth_state:"

function frontendUrl(env: Env, requestUrl: URL): string {
  return env.FRONTEND_URL || `${requestUrl.protocol}//${requestUrl.host}`
}

function errorRedirect(env: Env, requestUrl: URL, code: string): Response {
  const redirectUrl = new URL(frontendUrl(env, requestUrl))
  redirectUrl.searchParams.set("auth_error", code)
  return new Response(null, { status: 302, headers: { Location: redirectUrl.toString() } })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  try {
    const { env, request } = context

    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
    const { limited } = await isRateLimited(env.DB, ip, 10, 60, "auth")
    if (limited) {
      return new Response("Too many attempts", { status: 429 })
    }

    const url = new URL(request.url)
    const code = url.searchParams.get("code")
    const state = url.searchParams.get("state")
    const error = url.searchParams.get("error")

    if (error) {
      logger.info("Google OAuth error", { error })
      return errorRedirect(env, url, "access_denied")
    }

    if (!code || !state) {
      return errorRedirect(env, url, "invalid_state")
    }

    let storedState: string | null
    try {
      storedState = await env.AGENT_SESSIONS.get(`${AUTH_STATE_PREFIX}${state}`)
    } catch (err) {
      logger.error("OAuth state lookup failed", { error: err instanceof Error ? err.message : String(err) })
      return new Response("Internal server error", { status: 500 })
    }
    if (!storedState) {
      return errorRedirect(env, url, "invalid_state")
    }

    // Single-use: consume the state immediately so the callback cannot be replayed.
    try {
      await env.AGENT_SESSIONS.delete(`${AUTH_STATE_PREFIX}${state}`)
    } catch (err) {
      logger.error("OAuth state delete failed", { error: err instanceof Error ? err.message : String(err) })
      // The KV TTL will expire the key; continue with the flow.
    }

    // Exchange authorization code for tokens
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: env.GOOGLE_REDIRECT_URI,
        grant_type: "authorization_code",
      }),
    })

    if (!tokenResponse.ok) {
      const err = await tokenResponse.text()
      logger.error("Token exchange failed", { error: err })
      return errorRedirect(env, url, "provider")
    }

    const tokens = await tokenResponse.json() as { access_token: string }
    // Fetch user info from Google
    const userResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    })
    if (!userResponse.ok) {
      logger.error("Failed to fetch user info", { status: userResponse.status })
      return errorRedirect(env, url, "provider")
    }

    const googleUser = await userResponse.json() as {
      id: string
      email: string
      name: string
      picture: string
    }

    const now = Date.now()
    const userId = crypto.randomUUID()

    // Upsert user
    const existing = await env.DB.prepare(
      "SELECT id, deleted_at FROM users WHERE google_sub = ?"
    ).bind(googleUser.id).first<{ id: string; deleted_at: number | null }>()

    let dbUserId: string
    let isNew = false
    if (existing) {
      dbUserId = existing.id
      if (existing.deleted_at != null) {
        await env.DB.prepare(
          "UPDATE users SET email = ?, name = ?, avatar_url = ?, deleted_at = NULL, updated_at = ? WHERE id = ?"
        ).bind(googleUser.email, googleUser.name, googleUser.picture, now, dbUserId).run()
      } else {
        await env.DB.prepare(
          "UPDATE users SET email = ?, name = ?, avatar_url = ?, updated_at = ? WHERE id = ?"
        ).bind(googleUser.email, googleUser.name, googleUser.picture, now, dbUserId).run()
      }
    } else {
      isNew = true
      dbUserId = userId
      await env.DB.prepare(
        "INSERT INTO users (id, email, name, avatar_url, google_sub, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'free', ?, ?)"
      ).bind(dbUserId, googleUser.email, googleUser.name, googleUser.picture, googleUser.id, now, now).run()
    }

    // Create the session; the returned cookie is set on this origin so the
    // session ID never has to appear in the redirect URL.
    const { cookie } = await createSession(env.DB, dbUserId)

    // Open access: whitelist unconditionally (idempotent for new/returning users)
    await env.DB.prepare(
      "UPDATE users SET whitelisted = 1 WHERE id = ?"
    ).bind(dbUserId).run()

    if (isNew && env.RESEND_API_KEY) {
      const frontendUrlValue = frontendUrl(env, url)
      sendWelcomeEmail(
        env.RESEND_API_KEY,
        googleUser.email.toLowerCase().trim(),
        googleUser.name,
        frontendUrlValue,
      ).catch((err: unknown) => {
        console.error("[callback] welcome email failed:", err)
      })
    }

    const redirectUrl = new URL(frontendUrl(env, url))
    if (isNew) {
      redirectUrl.searchParams.set("is_new", "true")
    }

    const sessionCookie = url.protocol === "https:" ? `${cookie}; Secure` : cookie

    const responseHeaders = new Headers()
    responseHeaders.set("Location", redirectUrl.toString())
    responseHeaders.append("Set-Cookie", sessionCookie)

    return new Response(null, { status: 302, headers: responseHeaders })
  } catch (err) {
    logger.error("auth/callback failed", { error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined })
    return new Response("Authentication failed", { status: 500 })
  }
}
