import { createSession, parseCookies } from "../utils/auth"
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

    if (!code || !state) {
      return new Response("Missing code or state", { status: 400 })
    }

    const cookies = parseCookies(request.headers.get("Cookie"))
    const storedState = cookies["auth_state"]
    if (!storedState || storedState !== state) {
      return new Response("Invalid state parameter", { status: 400 })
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
      return new Response("Authentication failed", { status: 401 })
    }

    const tokens = await tokenResponse.json() as { access_token: string }
    // Fetch user info from Google
    const userResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    })
    if (!userResponse.ok) {
      return new Response("Failed to fetch user info", { status: 401 })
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

    // Create session early so we always have sessionId
    const { sessionId } = await createSession(env.DB, dbUserId)

    // Open access: whitelist unconditionally (idempotent for new/returning users)
    await env.DB.prepare(
      "UPDATE users SET whitelisted = 1 WHERE id = ?"
    ).bind(dbUserId).run()

    if (isNew && env.RESEND_API_KEY) {
      const frontendUrl = env.FRONTEND_URL || `${url.protocol}//${url.host}`
      sendWelcomeEmail(
        env.RESEND_API_KEY,
        googleUser.email.toLowerCase().trim(),
        googleUser.name,
        frontendUrl,
      ).catch((err: unknown) => {
        console.error("[callback] welcome email failed:", err)
      })
    }

    // Redirect to frontend with session ID as query param.
    const redirectTo = env.FRONTEND_URL || `${url.protocol}//${url.host}`
    const redirectUrl = new URL(redirectTo)
    redirectUrl.searchParams.set("session", sessionId)
    if (isNew) {
      redirectUrl.searchParams.set("is_new", "true")
    }

    const headersToSet = [
      "auth_state=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
    ]

    const responseHeaders = new Headers()
    responseHeaders.set("Location", redirectUrl.toString())
    for (const c of headersToSet) {
      responseHeaders.append("Set-Cookie", c)
    }

    return new Response(null, { status: 302, headers: responseHeaders })
  } catch (err) {
    logger.error("auth/callback failed", { error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined })
    return new Response("Authentication failed", { status: 500 })
  }
}
