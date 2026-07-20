import { createSession, parseCookies } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  GOOGLE_REDIRECT_URI: string
  FRONTEND_URL?: string
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 10, 60, "auth")
  if (limited) {
    return new Response("Too many attempts", {
      status: 429,
      headers: { "Retry-After": String(retryAfter ?? 60) },
    })
  }

  const url = new URL(request.url)
  const oauthError = url.searchParams.get("error")
  if (oauthError) {
    console.error("Google OAuth returned error:", oauthError)
    const redirectTo = env.FRONTEND_URL || `${url.protocol}//${url.host}`
    return Response.redirect(`${redirectTo}?auth_error=${encodeURIComponent(oauthError)}`, 302)
  }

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

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    console.error("Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET")
    return new Response("Server configuration error", { status: 500 })
  }

  const redirectUri = env.GOOGLE_REDIRECT_URI || `${url.origin}/api/auth/callback`

  // Exchange authorization code for tokens
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  })

  if (!tokenResponse.ok) {
    const err = await tokenResponse.text()
    console.error("Token exchange failed:", err)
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

  // Upsert user by google_sub or email
  const existing = await env.DB.prepare(
    "SELECT id FROM users WHERE google_sub = ? OR email = ?"
  ).bind(googleUser.id, googleUser.email).first<{ id: string }>()

  let dbUserId: string
  if (existing) {
    dbUserId = existing.id
    await env.DB.prepare(
      "UPDATE users SET email = ?, name = ?, avatar_url = ?, google_sub = ?, updated_at = ? WHERE id = ?"
    ).bind(googleUser.email, googleUser.name, googleUser.picture, googleUser.id, now, dbUserId).run()
  } else {
    dbUserId = userId
    await env.DB.prepare(
      "INSERT INTO users (id, email, name, avatar_url, google_sub, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'free', ?, ?)"
    ).bind(dbUserId, googleUser.email, googleUser.name, googleUser.picture, googleUser.id, now, now).run()
  }

  // Create session
  const { sessionId } = await createSession(env.DB, dbUserId)

  // Redirect to frontend with session ID as query param.
  // The frontend will exchange it for a session cookie via /api/auth/claim-session.
  // This avoids cross-origin cookie issues in dev (Vite :5173 → Wrangler :8788).
  const redirectTo = env.FRONTEND_URL || `${url.protocol}//${url.host}`
  const redirectUrl = new URL(redirectTo)
  redirectUrl.searchParams.set("session", sessionId)

  const isSecure = url.protocol === "https:"
  const secureFlags = isSecure ? "; Secure" : ""

  const headers = new Headers()
  headers.set("Location", redirectUrl.toString())
  headers.append("Set-Cookie", `auth_state=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlags}`)

  return new Response(null, { status: 302, headers })
}

