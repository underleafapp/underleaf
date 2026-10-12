import { AuthDomainError } from "@underleaf/contracts/errors"
import { getSessionPromise, type ApiContextData } from "../types/context"

const SESSION_TTL_DAYS = 30
const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
const SESSION_COOKIE = "__session"
const SESSION_REFRESH_THRESHOLD_MS = 24 * 60 * 60 * 1000
const MAX_ACTIVE_SESSIONS_PER_USER = 20
const D1_QUERY_TIMEOUT_MS = 10000

type RequestHeaders = { get(name: string): string | null }
type RequestLike = { headers: RequestHeaders }

export async function d1Query<T>(promise: Promise<T>, timeoutMs: number = D1_QUERY_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error("D1 query timed out")), timeoutMs)
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(controller.signal.reason))
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export interface User {
  id: string
  email: string
  name: string | null
  avatar_url: string | null
  plan: string
  dodo_customer_id: string | null
  created_at: number
  updated_at: number
  whitelisted: number
  invited_by: string | null
  onboarding_completed_at: number | null
}

export interface AdminAuthorizationEnv {
  /** Comma-separated email addresses granted operator access by deployment config. */
  ADMIN_EMAILS?: string
  /** Comma-separated user IDs granted operator access by deployment config. */
  ADMIN_USER_IDS?: string
}

function configuredValues(value: string | undefined): Set<string> {
  return new Set((value ?? "")
    .split(/[\s,]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean))
}

/**
 * Operator access is an explicit deployment concern. `whitelisted` is a
 * legacy waitlist field and must never be used as an authorization signal.
 * Either an exact configured user ID or normalized email may be granted
 * access. With no configuration, no account is an operator.
 */
export function isAdminUser(user: Pick<User, "id" | "email">, env: AdminAuthorizationEnv): boolean {
  const ids = configuredValues(env.ADMIN_USER_IDS)
  const emails = configuredValues(env.ADMIN_EMAILS)
  return ids.has(user.id.toLowerCase()) || emails.has(user.email.trim().toLowerCase())
}

interface SessionRow {
  id: string
  user_id: string
  created_at: number
  expires_at: number
}

export function parseCookies(header: string | null): Record<string, string> {
  if (!header) return {}
  const cookies: Record<string, string> = {}
  for (const part of header.split(";")) {
    const eq = part.indexOf("=")
    if (eq === -1) continue
    const name = part.slice(0, eq).trim()
    const value = part.slice(eq + 1).trim()
    cookies[name] = value
  }
  return cookies
}

function serializeCookie(name: string, value: string, maxAge: number): string {
  const parts = [`${name}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax"]
  if (maxAge > 0) parts.push(`Max-Age=${maxAge}`)
  return parts.join("; ")
}

async function resolveSessionUser(
  request: RequestLike,
  env: { DB: D1Database }
): Promise<{ user: User } | null> {
  const cookie = parseCookies(request.headers.get("Cookie"))
  const sessionId = cookie[SESSION_COOKIE]
  if (!sessionId) return null

  const session = await d1Query(
    env.DB.prepare(
      "SELECT id, user_id, created_at, expires_at FROM sessions WHERE id = ? AND expires_at > ? AND deleted_at IS NULL"
    ).bind(sessionId, Date.now()).first<SessionRow>()
  ).catch(() => null)
  if (!session) return null

  const user = await d1Query(
    env.DB.prepare(
      "SELECT id, email, name, avatar_url, plan, dodo_customer_id, created_at, updated_at, whitelisted, invited_by, onboarding_completed_at FROM users WHERE id = ? AND deleted_at IS NULL"
    ).bind(session.user_id).first<User>()
  ).catch(() => null)
  if (!user) return null

  const now = Date.now()
  if (session.expires_at - now < SESSION_REFRESH_THRESHOLD_MS) {
    const newExpiresAt = now + SESSION_TTL_MS
    try {
      await d1Query(
        env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?")
          .bind(newExpiresAt, sessionId).run()
      )
    } catch {
      // Session refresh is best-effort
    }
  }

  return { user }
}

export class AuthenticationRequiredError extends AuthDomainError {
  constructor() {
    super("AUTH_REQUIRED", "Authentication required", { status: 401 })
    this.name = "AuthenticationRequiredError"
  }
}

type SessionContext = { request: RequestLike; env: { DB: D1Database }; data?: ApiContextData }

/**
 * Single session boundary for Pages handlers and Hono middleware. The cache
 * is request/DB scoped, so concurrent route consumers share one lookup while
 * separate requests and test databases never share authentication state.
 */
export class AuthService {
  private readonly requestCache = new WeakMap<object, WeakMap<object, Promise<{ user: User } | null>>>()

  optional(request: RequestLike, env: { DB: D1Database }): Promise<{ user: User } | null> {
    const requestKey = request as object
    const dbKey = env.DB as object
    let dbCache = this.requestCache.get(requestKey)
    if (!dbCache) {
      dbCache = new WeakMap<object, Promise<{ user: User } | null>>()
      this.requestCache.set(requestKey, dbCache)
    }
    const cached = dbCache.get(dbKey)
    if (cached) return cached
    const resolved = resolveSessionUser(request, env)
    dbCache.set(dbKey, resolved)
    return resolved
  }

  async required(request: RequestLike, env: { DB: D1Database }): Promise<{ user: User }> {
    const session = await this.optional(request, env)
    if (!session) throw new AuthenticationRequiredError()
    return session
  }

  optionalContext(context: SessionContext): Promise<{ user: User } | null> {
    const cached = context.data ? getSessionPromise({ data: context.data }) : undefined
    if (cached) return cached
    return this.optional(context.request, context.env)
  }

  requiredContext(context: SessionContext): Promise<{ user: User }> {
    const cached = context.data ? getSessionPromise({ data: context.data }) : undefined
    if (cached) return cached.then((session) => {
      if (!session) throw new AuthenticationRequiredError()
      return session
    })
    return this.required(context.request, context.env)
  }
}

export const authService = new AuthService()

/** Backward-compatible optional access for direct Pages handlers. */
export function getSessionUser(
  request: RequestLike,
  env: { DB: D1Database },
): Promise<{ user: User } | null> {
  return authService.optional(request, env)
}

/** Reuse middleware's promise, falling back to request-local memoization. */
export function getContextSessionUser(
  context: SessionContext,
): Promise<{ user: User } | null> {
  const cached = context.data ? getSessionPromise({ data: context.data }) : undefined
  return cached ?? authService.optional(context.request, context.env)
}

export async function createSession(
  db: D1Database,
  userId: string
): Promise<{ sessionId: string; cookie: string }> {
  const sessionId = crypto.randomUUID()
  const now = Date.now()
  const expiresAt = now + SESSION_TTL_MS

  await cleanupExpiredSessions(db)

  await d1Query(
    db.prepare(
      "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
    ).bind(sessionId, userId, now, expiresAt).run()
  )

  const activeCount = await d1Query(
    db.prepare(
      "SELECT COUNT(*) as count FROM sessions WHERE user_id = ? AND expires_at > ? AND deleted_at IS NULL"
    ).bind(userId, now).first<{ count: number }>()
  ).catch(() => null)

  if (activeCount && activeCount.count > MAX_ACTIVE_SESSIONS_PER_USER) {
    // The count is only a cheap gate. The mutation itself computes overflow
    // from current rows, so concurrent creators cannot both delete based on
    // the same stale (count - max) value and over-prune the session set.
    await d1Query(
      db.prepare(
        `UPDATE sessions SET deleted_at = ? WHERE id IN (
          SELECT id FROM sessions
          WHERE user_id = ? AND expires_at > ? AND deleted_at IS NULL
          ORDER BY expires_at DESC, created_at DESC, id DESC
          LIMIT -1 OFFSET ?
        )`
      ).bind(now, userId, now, MAX_ACTIVE_SESSIONS_PER_USER).run()
    )
  }

  const cookie = serializeCookie(SESSION_COOKIE, sessionId, SESSION_TTL_DAYS * 24 * 60 * 60)
  return { sessionId, cookie }
}

export async function deleteSession(
  db: D1Database,
  sessionId: string
): Promise<void> {
  await db.prepare("UPDATE sessions SET deleted_at = ? WHERE id = ?").bind(Date.now(), sessionId).run()
}

export async function cleanupExpiredSessions(db: D1Database): Promise<number> {
  const now = Date.now()
  const result = await db.prepare(
    "UPDATE sessions SET deleted_at = ? WHERE expires_at <= ? AND deleted_at IS NULL"
  ).bind(now, now).run()
  return result.meta.changes ?? 0
}

export const expiredCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
