import { deleteSession, parseCookies } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { json, getCorsHeaders } from "../utils/cors"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 10, 60, "auth")
  if (limited) {
    return json({ error: "Too many attempts", retryAfter }, 429, {
      "Retry-After": String(retryAfter ?? 60),
    })
  }

  const cookie = parseCookies(request.headers.get("Cookie"))
  const sessionId = cookie["__session"]
  if (sessionId) {
    await deleteSession(env.DB, sessionId)
  }
  const isSecure = new URL(request.url).protocol === "https:"
  return json({ ok: true }, 200, {
    "Set-Cookie": `__session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isSecure ? "; Secure" : ""}`,
  })
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, {
    headers: getCorsHeaders(context.request.headers.get("Origin")),
  })
}
