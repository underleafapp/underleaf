import { isRateLimited } from "../utils/rate-limit"
import { getCorsHeaders } from "../utils/cors"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"

  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 10, 60, "auth")
  if (limited) {
    console.warn(`[Claim Session] Rate limit exceeded for IP: ${ip}`)
    return new Response(JSON.stringify({ error: "Too many attempts", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  const body = await request.json() as { sessionId?: string }
  console.log(`[Claim Session] Claim request received for sessionId: ${body.sessionId ? body.sessionId.substring(0, 8) + '...' : 'NONE'}`)

  if (!body.sessionId) {
    console.error("[Claim Session] ERROR: Missing sessionId in request body")
    return new Response(JSON.stringify({ error: "Missing sessionId" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const session = await env.DB.prepare(
    "SELECT id, expires_at FROM sessions WHERE id = ? AND expires_at > ?"
  ).bind(body.sessionId, Date.now()).first<{ id: string; expires_at: number }>()

  if (!session) {
    console.error(`[Claim Session] ERROR: Invalid or expired session: ${body.sessionId}`)
    return new Response(JSON.stringify({ error: "Invalid or expired session" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const isSecure = new URL(request.url).protocol === "https:"
  const cookie = `__session=${session.id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}${isSecure ? "; Secure" : ""}`

  console.log(`[Claim Session] Session verified for id ${session.id.substring(0, 8)}..., setting session cookie`)

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": cookie,
      ...cors,
    },
  })
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, {
    headers: getCorsHeaders(context.request.headers.get("Origin")),
  })
}
