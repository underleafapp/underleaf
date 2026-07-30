import { createSession, parseCookies } from "../../utils/auth"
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
      logger.error("GitHub OAuth error", { error })
      return new Response("Authentication denied", { status: 401 })
    }

    if (!code || !state) {
      return new Response("Missing code or state", { status: 400 })
    }

    const cookies = parseCookies(request.headers.get("Cookie"))
    const storedState = cookies["auth_state"]
    if (!storedState || storedState !== state) {
      return new Response("Invalid state parameter", { status: 400 })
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
      return new Response("Authentication failed", { status: 401 })
    }

    const tokens = await tokenResponse.json() as { access_token: string }

    // Fetch GitHub user profile
    const userResponse = await fetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    })
    if (!userResponse.ok) {
      return new Response("Failed to fetch user info", { status: 401 })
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
      return new Response("No verified email found on GitHub account", { status: 400 })
    }

    const now = Date.now()
    const userId = crypto.randomUUID()
    const githubSub = String(githubUser.id)

    // Upsert user with account linking:
    // 1. First try to match by github_sub (existing GitHub user)
    // 2. If no match, try by email (link with existing Google user)
    let existing = await env.DB.prepare(
      "SELECT id, deleted_at, whitelisted FROM users WHERE github_sub = ?"
    ).bind(githubSub).first<{ id: string; deleted_at: number | null; whitelisted: number }>()

    if (!existing) {
      existing = await env.DB.prepare(
        "SELECT id, deleted_at, whitelisted FROM users WHERE email = ?"
      ).bind(email).first<{ id: string; deleted_at: number | null; whitelisted: number }>()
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

    // Create session early so we always have sessionId
    const { sessionId } = await createSession(env.DB, dbUserId)

    // Auto-add to waitlist if not whitelisted
    const isWhitelisted = existing?.whitelisted === 1
    if (!isWhitelisted) {
      const normalizedEmail = email.toLowerCase().trim()
      const waitlistEntry = await env.DB.prepare(
        "SELECT id, pre_approved FROM waitlist WHERE email = ?"
      ).bind(normalizedEmail).first<{ id: string; pre_approved: number }>()

      if (waitlistEntry) {
        if (waitlistEntry.pre_approved === 1) {
          // Pre-approved: auto-whitelist and remove from queue
          await env.DB.prepare(
            "UPDATE users SET whitelisted = 1 WHERE id = ?"
          ).bind(dbUserId).run()

          await env.DB.prepare(
            "DELETE FROM waitlist WHERE id = ?"
          ).bind(waitlistEntry.id).run()

          if (env.RESEND_API_KEY) {
            const frontendUrl = env.FRONTEND_URL || `${url.protocol}//${url.host}`
            sendWelcomeEmail(
              env.RESEND_API_KEY,
              normalizedEmail,
              githubUser.name,
              frontendUrl,
            ).catch((err: unknown) => {
              console.error("[github/callback] welcome email failed:", err)
            })
          }
        }
      } else {
        const waitlistId = crypto.randomUUID()
        const maxPos = await env.DB.prepare(
          "SELECT COALESCE(MAX(position), 0) as max_pos FROM waitlist"
        ).first<{ max_pos: number }>()
        const position = (maxPos?.max_pos ?? 0) + 1

        await env.DB.prepare(
          "INSERT INTO waitlist (id, email, position, status, created_at, updated_at) VALUES (?, ?, ?, 'waiting', ?, ?)"
        ).bind(waitlistId, normalizedEmail, position, now, now).run()
      }
    }

    // Redirect to frontend with session ID as query param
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
    logger.error("auth/github/callback failed", { error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined })
    return new Response("Authentication failed", { status: 500 })
  }
}
