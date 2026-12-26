import type { D1Database, Env, Network } from "./platform"
import { ApiError, parseCookies, randomId, redirect, serializeCookie, sha256Hex } from "./http"
import { APP_TOKEN_TTL_MS, AUTH_STATE_TTL_MS, SESSION_TTL_MS } from "./limits"

/**
 * Accounts, as the old hosted Underleaf had them: Google sign-in, a `users` row per person and a `sessions` row per
 * signed-in browser (the same tables and cookie, so earlier accounts carry over). The app and the command line sign in
 * through the same Google page and get a long-lived token back on a loopback address, as `gh auth login` does.
 */

export const SESSION_COOKIE = "__session"
const TOKEN_PREFIX = "ul_"

export interface User {
  id: string
  email: string
  name: string | null
  avatar_url: string | null
}

export interface Signed {
  user: User
  /** A browser session (cookie) or an app token (Authorization header). */
  via: "cookie" | "token"
  /** The session id or the token's hash, for signing out. */
  credential: string
}

export function publicUser(user: User) {
  return { id: user.id, email: user.email, name: user.name, avatarUrl: user.avatar_url }
}

async function userById(db: D1Database, id: string): Promise<User | null> {
  return db.prepare("SELECT id, email, name, avatar_url FROM users WHERE id = ? AND deleted_at IS NULL").bind(id).first<User>()
}

/** Who sent the request, from its app token or session cookie; null when nobody is signed in. */
export async function authenticate(request: Request, env: Env, now = Date.now()): Promise<Signed | null> {
  const authorization = request.headers.get("Authorization")
  if (authorization?.startsWith("Bearer ")) {
    const token = authorization.slice(7).trim()
    if (!token.startsWith(TOKEN_PREFIX)) return null
    const hash = await sha256Hex(token)
    const row = await env.DB.prepare("SELECT user_id, expires_at FROM api_tokens WHERE token_hash = ? AND deleted_at IS NULL AND expires_at > ?")
      .bind(hash, now).first<{ user_id: string; expires_at: number }>()
    if (!row) return null
    const user = await userById(env.DB, row.user_id)
    if (!user) return null
    // Used at least once a day: renewed, so a token in use never runs out.
    await env.DB.prepare("UPDATE api_tokens SET last_used_at = ?, expires_at = ? WHERE token_hash = ? AND (last_used_at IS NULL OR last_used_at < ?)")
      .bind(now, now + APP_TOKEN_TTL_MS, hash, now - 86_400_000).run()
    return { user, via: "token", credential: hash }
  }
  const sessionId = parseCookies(request.headers.get("Cookie"))[SESSION_COOKIE]
  if (!sessionId) return null
  const session = await env.DB.prepare("SELECT user_id, expires_at FROM sessions WHERE id = ? AND expires_at > ? AND deleted_at IS NULL")
    .bind(sessionId, now).first<{ user_id: string; expires_at: number }>()
  if (!session) return null
  const user = await userById(env.DB, session.user_id)
  if (!user) return null
  if (session.expires_at - now < 86_400_000) {
    await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").bind(now + SESSION_TTL_MS, sessionId).run()
  }
  return { user, via: "cookie", credential: sessionId }
}

export async function requireUser(request: Request, env: Env): Promise<Signed> {
  const signed = await authenticate(request, env)
  if (!signed) throw new ApiError(401, "signed_out", "Sign in to Underleaf first.")
  // A page that holds the session cookie may only be driven from this site: another site's form or script cannot
  // reach these endpoints with the person's cookie (SameSite=Lax already keeps it off cross-site POSTs).
  if (signed.via === "cookie" && request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("Origin")
    if (!origin || origin !== new URL(request.url).origin) throw new ApiError(403, "bad_origin", "This request must come from Underleaf itself.")
  }
  return signed
}

/** A return path on this site only: "/s/abc", never "//evil.example" or "https://…". */
export function safeReturnPath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\u0000-\u001f]/.test(value)) return "/"
  return value.slice(0, 500)
}

/** GET /api/auth/google: off to Google's sign-in page. `app_port` + `app_state` sign the app or command line in. */
export async function startGoogleSignIn(request: Request, env: Env, now = Date.now()): Promise<Response> {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_REDIRECT_URI) throw new ApiError(503, "not_configured", "Sign-in is not set up on this server.")
  const url = new URL(request.url)
  const appPort = url.searchParams.get("app_port")
  const appState = url.searchParams.get("app_state")
  let port: number | null = null
  if (appPort !== null || appState !== null) {
    port = Number(appPort)
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new ApiError(400, "bad_request", "app_port must be a port from 1024 to 65535.")
    if (!appState || !/^[A-Za-z0-9_-]{16,128}$/.test(appState)) throw new ApiError(400, "bad_request", "app_state must be 16 to 128 letters, digits, - or _.")
  }
  const state = randomId(32)
  await env.DB.prepare("DELETE FROM auth_states WHERE created_at < ?").bind(now - AUTH_STATE_TTL_MS).run()
  await env.DB.prepare("INSERT INTO auth_states (state, created_at, return_to, app_port, app_state) VALUES (?, ?, ?, ?, ?)")
    .bind(state, now, safeReturnPath(url.searchParams.get("return")), port, port === null ? null : appState).run()
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  })
  return redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`)
}

interface GoogleUser {
  id: string
  email: string
  name?: string
  picture?: string
  verified_email?: boolean
}

async function upsertUser(db: D1Database, google: GoogleUser, now: number): Promise<string> {
  const existing = await db.prepare("SELECT id FROM users WHERE google_sub = ?").bind(google.id).first<{ id: string }>()
  if (existing) {
    await db.prepare("UPDATE users SET email = ?, name = ?, avatar_url = ?, deleted_at = NULL, updated_at = ? WHERE id = ?")
      .bind(google.email, google.name ?? null, google.picture ?? null, now, existing.id).run()
    return existing.id
  }
  // An account from before Google ids were kept (or one made with the same address): found by e-mail.
  const byEmail = await db.prepare("SELECT id FROM users WHERE email = ? AND google_sub IS NULL").bind(google.email).first<{ id: string }>()
  if (byEmail) {
    await db.prepare("UPDATE users SET google_sub = ?, name = ?, avatar_url = ?, deleted_at = NULL, updated_at = ? WHERE id = ?")
      .bind(google.id, google.name ?? null, google.picture ?? null, now, byEmail.id).run()
    return byEmail.id
  }
  const id = crypto.randomUUID()
  await db.prepare("INSERT INTO users (id, email, name, avatar_url, google_sub, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'free', ?, ?)")
    .bind(id, google.email, google.name ?? null, google.picture ?? null, google.id, now, now).run()
  return id
}

export async function createSession(db: D1Database, userId: string, now: number): Promise<string> {
  const id = randomId(40)
  await db.prepare("UPDATE sessions SET deleted_at = ? WHERE expires_at <= ? AND deleted_at IS NULL").bind(now, now).run()
  await db.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").bind(id, userId, now, now + SESSION_TTL_MS).run()
  return id
}

export async function createAppToken(db: D1Database, userId: string, now: number): Promise<string> {
  const token = `${TOKEN_PREFIX}${randomId(40)}`
  await db.prepare("INSERT INTO api_tokens (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256Hex(token), userId, now, now + APP_TOKEN_TTL_MS).run()
  return token
}

function signInFailed(url: URL, code: string, returnTo = "/"): Response {
  const target = new URL(returnTo, url.origin)
  target.searchParams.set("auth_error", code)
  return redirect(target.pathname + target.search)
}

/** GET /api/auth/callback: Google sends the person back here with a code; it becomes a session or an app token. */
export async function finishGoogleSignIn(request: Request, env: Env, network: Network, now = Date.now()): Promise<Response> {
  const url = new URL(request.url)
  const state = url.searchParams.get("state") ?? ""
  // Single use: taken out as it is read, so a callback cannot be replayed.
  const pending = state
    ? await env.DB.prepare("DELETE FROM auth_states WHERE state = ? AND created_at > ? RETURNING return_to, app_port, app_state")
      .bind(state, now - AUTH_STATE_TTL_MS).first<{ return_to: string | null; app_port: number | null; app_state: string | null }>()
    : null
  if (!pending) return signInFailed(url, "expired")
  const toApp = (params: Record<string, string>) => redirect(`http://127.0.0.1:${pending.app_port}/callback?${new URLSearchParams({ ...params, state: pending.app_state ?? "" })}`)
  const fail = (code: string) => (pending.app_port ? toApp({ error: code }) : signInFailed(url, code, pending.return_to ?? "/"))
  const code = url.searchParams.get("code")
  if (url.searchParams.get("error") || !code) return fail("denied")
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) return fail("not_configured")

  const tokenResponse = await network.fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: env.GOOGLE_REDIRECT_URI, grant_type: "authorization_code" }).toString(),
  })
  if (!tokenResponse.ok) return fail("provider")
  const { access_token: accessToken } = await tokenResponse.json() as { access_token?: string }
  if (!accessToken) return fail("provider")
  const userResponse = await network.fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: `Bearer ${accessToken}` } })
  if (!userResponse.ok) return fail("provider")
  const google = await userResponse.json() as GoogleUser
  if (!google.id || !google.email || google.verified_email === false) return fail("provider")

  // The address can already belong to another account (e-mail is unique): say so where the person is waiting.
  const userId = await upsertUser(env.DB, google, now).catch((error: unknown) => {
    console.error("[auth]", error)
    return null
  })
  if (!userId) return fail("account_conflict")
  if (pending.app_port) return toApp({ token: await createAppToken(env.DB, userId, now) })
  const session = await createSession(env.DB, userId, now)
  return redirect(pending.return_to ?? "/", [serializeCookie(SESSION_COOKIE, session, SESSION_TTL_MS / 1000, url.protocol === "https:")])
}

/** POST /api/auth/signout: ends this browser's session, or turns this app token off. */
export async function signOut(request: Request, env: Env, now = Date.now()): Promise<Response> {
  const signed = await authenticate(request, env, now)
  const secure = new URL(request.url).protocol === "https:"
  const clear = serializeCookie(SESSION_COOKIE, "", 0, secure)
  if (signed?.via === "token") await env.DB.prepare("UPDATE api_tokens SET deleted_at = ? WHERE token_hash = ?").bind(now, signed.credential).run()
  if (signed?.via === "cookie") await env.DB.prepare("UPDATE sessions SET deleted_at = ? WHERE id = ?").bind(now, signed.credential).run()
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Set-Cookie": clear } })
}
