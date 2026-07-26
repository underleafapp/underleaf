import { createSession, parseCookies } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  GOOGLE_REDIRECT_URI: string
  FRONTEND_URL?: string
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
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
    "SELECT id, deleted_at, whitelisted FROM users WHERE google_sub = ?"
  ).bind(googleUser.id).first<{ id: string; deleted_at: number | null; whitelisted: number }>()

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

  // Auto-add to waitlist if not whitelisted
  const isWhitelisted = existing?.whitelisted === 1
  if (!isWhitelisted) {
    const email = googleUser.email.toLowerCase().trim()
    const waitlistEntry = await env.DB.prepare(
      "SELECT id FROM waitlist WHERE email = ?"
    ).bind(email).first<{ id: string }>()
    if (!waitlistEntry) {
      const waitlistId = crypto.randomUUID()
      const referralCode = `UNDER-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
      const maxPos = await env.DB.prepare(
        "SELECT COALESCE(MAX(position), 0) as max_pos FROM waitlist"
      ).first<{ max_pos: number }>()
      const position = (maxPos?.max_pos ?? 0) + 1
      await env.DB.prepare(
        "INSERT INTO waitlist (id, email, position, status, referral_code, created_at, updated_at) VALUES (?, ?, ?, 'waiting', ?, ?, ?)"
      ).bind(waitlistId, email, position, referralCode, now, now).run()
    }
  }

  // Create session
  const { sessionId } = await createSession(env.DB, dbUserId)

  // Redirect to frontend with session ID as query param.
  // The frontend will exchange it for a session cookie via /api/auth/claim-session.
  // This avoids cross-origin cookie issues in dev (Vite :5173 → Wrangler :8788).
  const redirectTo = env.FRONTEND_URL || `${url.protocol}//${url.host}`
  const redirectUrl = new URL(redirectTo)
  redirectUrl.searchParams.set("session", sessionId)
  if (isNew) {
    redirectUrl.searchParams.set("is_new", "true")
  }

  const headers = new Headers()
  headers.set("Location", redirectUrl.toString())
  headers.append("Set-Cookie", "auth_state=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0")

  return new Response(null, { status: 302, headers })
}

