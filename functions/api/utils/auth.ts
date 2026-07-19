const SESSION_TTL_DAYS = 30
const SESSION_COOKIE = "__session"

interface User {
  id: string
  email: string
  name: string | null
  avatar_url: string | null
  plan: string
  created_at: number
  updated_at: number
}

interface Session {
  id: string
  user_id: string
  created_at: number
  expires_at: number
}

function parseCookies(header: string | null): Record<string, string> {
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

export async function getSessionUser(
  request: Request,
  env: { DB: D1Database }
): Promise<{ user: User } | null> {
  const cookie = parseCookies(request.headers.get("Cookie"))
  const sessionId = cookie[SESSION_COOKIE]
  if (!sessionId) return null

  const session = await env.DB.prepare(
    "SELECT id, user_id, created_at, expires_at FROM sessions WHERE id = ? AND expires_at > ?"
  ).bind(sessionId, Date.now()).first<Session>()
  if (!session) return null

  const user = await env.DB.prepare(
    "SELECT id, email, name, avatar_url, plan, created_at, updated_at FROM users WHERE id = ?"
  ).bind(session.user_id).first<User>()
  if (!user) return null

  return { user }
}

export async function createSession(
  db: D1Database,
  userId: string
): Promise<{ sessionId: string; cookie: string }> {
  const sessionId = crypto.randomUUID()
  const now = Date.now()
  const expiresAt = now + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000

  await db.prepare(
    "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
  ).bind(sessionId, userId, now, expiresAt).run()

  const cookie = serializeCookie(SESSION_COOKIE, sessionId, SESSION_TTL_DAYS * 24 * 60 * 60)
  return { sessionId, cookie }
}

export async function deleteSession(
  db: D1Database,
  sessionId: string
): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE id = ?").bind(sessionId).run()
}

export const expiredCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
