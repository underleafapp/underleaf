import { createSession } from "../../utils/auth"
import { isRateLimited } from "../../utils/rate-limit"
import { sendWelcomeEmail } from "../../utils/email"
import type { Logger } from "../../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  GITHUB_CLIENT_ID: string
  GITHUB_CLIENT_SECRET: string
  GITHUB_REDIRECT_URI: string
  FRONTEND_URL?: string
  RESEND_API_KEY?: string
}

interface GitHubUser {
  id: number
  login: string
  name: string | null
  email: string | null
  avatar_url: string
}

interface GitHubEmail {
  email: string
  primary: boolean
  verified: boolean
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
      logger.info("GitHub OAuth error", { error })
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

    // Exchange authorization code for access token
    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: env.GITHUB_REDIRECT_URI,
      }),
    })

    if (!tokenResponse.ok) {
      const err = await tokenResponse.text()
      logger.error("GitHub token exchange failed", { error: err })
      return errorRedirect(env, url, "provider")
    }

    const tokens = await tokenResponse.json() as { access_token: string }

    // Fetch GitHub user profile
    const userResponse = await fetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    })
    if (!userResponse.ok) {
      logger.error("Failed to fetch user info", { status: userResponse.status })
      return errorRedirect(env, url, "provider")
    }

    const githubUser = await userResponse.json() as GitHubUser

    // Fetch primary verified email if not returned in profile
    let email = githubUser.email
    if (!email) {
      const emailResponse = await fetch("https://api.github.com/user/emails", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      })
      if (emailResponse.ok) {
        const emails = await emailResponse.json() as GitHubEmail[]
        const primary = emails.find((e) => e.primary && e.verified)
        if (primary) {
          email = primary.email
        }
      }
    }

    if (!email) {
      return errorRedirect(env, url, "provider")
    }

    const now = Date.now()
    const userId = crypto.randomUUID()
    const githubSub = String(githubUser.id)

    // Upsert user with account linking:
    // 1. First try to match by github_sub (existing GitHub user)
    // 2. If no match, try by email (link with existing Google user)
    let existing = await env.DB.prepare(
      "SELECT id, deleted_at FROM users WHERE github_sub = ?"
    ).bind(githubSub).first<{ id: string; deleted_at: number | null }>()

    if (!existing) {
      existing = await env.DB.prepare(
        "SELECT id, deleted_at FROM users WHERE email = ?"
      ).bind(email).first<{ id: string; deleted_at: number | null }>()
    }

    let dbUserId: string
    let isNew = false
    if (existing) {
      dbUserId = existing.id
      if (existing.deleted_at != null) {
        await env.DB.prepare(
          "UPDATE users SET email = ?, name = ?, avatar_url = ?, github_sub = ?, deleted_at = NULL, updated_at = ? WHERE id = ?"
        ).bind(email, githubUser.name, githubUser.avatar_url, githubSub, now, dbUserId).run()
      } else {
        await env.DB.prepare(
          "UPDATE users SET email = ?, name = ?, avatar_url = ?, github_sub = COALESCE(github_sub, ?), updated_at = ? WHERE id = ?"
        ).bind(email, githubUser.name, githubUser.avatar_url, githubSub, now, dbUserId).run()
      }
    } else {
      isNew = true
      dbUserId = userId
      await env.DB.prepare(
        "INSERT INTO users (id, email, name, avatar_url, github_sub, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'free', ?, ?)"
      ).bind(dbUserId, email, githubUser.name, githubUser.avatar_url, githubSub, now, now).run()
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
        email.toLowerCase().trim(),
        githubUser.name,
        frontendUrlValue,
      ).catch((err: unknown) => {
        console.error("[github/callback] welcome email failed:", err)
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
    logger.error("auth/github/callback failed", { error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined })
    return new Response("Authentication failed", { status: 500 })
  }
}
