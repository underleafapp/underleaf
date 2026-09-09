import { createSession } from "../utils/auth"
import { parseCookies } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  GOOGLE_REDIRECT_URI: string
  FRONTEND_URL?: string
  ADMIN_EMAILS?: string
  ADMIN_USER_IDS?: string
}

const AUTH_STATE_PREFIX = "auth_state:"
const OAUTH_STATE_COOKIE = "__oauth_state"
const DESKTOP_AUTH_TTL_MS = 2 * 60 * 1000

interface StoredOAuthState {
  browserBinding: string
  desktopChallenge?: string | null
  desktopState?: string | null
}

function parseStoredState(value: string): StoredOAuthState | null {
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>
    return typeof parsed.browserBinding === "string"
      ? {
          browserBinding: parsed.browserBinding,
          desktopChallenge: typeof parsed.desktopChallenge === "string" ? parsed.desktopChallenge : null,
          desktopState: typeof parsed.desktopState === "string" ? parsed.desktopState : null,
        }
      : null
  } catch {
    return null
  }
}

function randomBase64Url(bytesLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(bytesLength))
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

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

    const browserBinding = parseCookies(request.headers.get("Cookie"))[OAUTH_STATE_COOKIE]
    if (!browserBinding) {
      return errorRedirect(env, url, "invalid_state")
    }

    let storedState: string | null
    try {
      storedState = await env.AGENT_SESSIONS.get(`${AUTH_STATE_PREFIX}${state}`)
    } catch (err) {
      logger.error("OAuth state lookup failed", { error: err })
      return new Response("Internal server error", { status: 500 })
    }
    const stored = storedState ? parseStoredState(storedState) : null
    if (!stored || stored.browserBinding !== browserBinding) {
      return errorRedirect(env, url, "invalid_state")
    }

    // Single-use: consume the state immediately so the callback cannot be replayed.
    try {
      await env.AGENT_SESSIONS.delete(`${AUTH_STATE_PREFIX}${state}`)
    } catch (err) {
      logger.error("OAuth state delete failed", { error: err })
      // Continuing here turns a transient KV failure into a replayable OAuth
      // callback for the remainder of the state TTL. Do not exchange the
      // provider code until the single-use claim has been consumed.
      return new Response("Internal server error", { status: 500 })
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

    if (stored.desktopChallenge && stored.desktopState) {
      const desktopCode = randomBase64Url(32)
      const now = Date.now()
      await env.DB.prepare(
        "INSERT INTO desktop_auth_codes (code_hash, user_id, code_challenge, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
      ).bind(await sha256Hex(desktopCode), dbUserId, stored.desktopChallenge, now + DESKTOP_AUTH_TTL_MS, now).run()

      const handoff = new URL("underleaf://auth")
      handoff.searchParams.set("code", desktopCode)
      handoff.searchParams.set("state", stored.desktopState)
      const headers = new Headers({ Location: handoff.toString(), "Cache-Control": "no-store" })
      headers.append("Set-Cookie", `${OAUTH_STATE_COOKIE}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${url.protocol === "https:" ? "; Secure" : ""}`)
      return new Response(null, { status: 302, headers })
    }

    // Create the session; the returned cookie is set on this origin so the
    // session ID never has to appear in the redirect URL.
    const { cookie } = await createSession(env.DB, dbUserId)

    const redirectUrl = new URL(frontendUrl(env, url))
    if (isNew) {
      redirectUrl.searchParams.set("is_new", "true")
    }

    const sessionCookie = url.protocol === "https:" ? `${cookie}; Secure` : cookie

    const responseHeaders = new Headers()
    responseHeaders.set("Location", redirectUrl.toString())
    responseHeaders.append("Set-Cookie", sessionCookie)
    // Clear the one-time browser binding after a successful callback.
    responseHeaders.append(
      "Set-Cookie",
      `${OAUTH_STATE_COOKIE}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${url.protocol === "https:" ? "; Secure" : ""}`,
    )

    return new Response(null, { status: 302, headers: responseHeaders })
  } catch (err) {
    logger.error("auth/callback failed", { error: err })
    return new Response("Authentication failed", { status: 500 })
  }
}
