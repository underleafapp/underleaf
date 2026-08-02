import { deleteSession, parseCookies } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { json } from "../utils/cors"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 10, 60, "auth")
  if (limited) {
    return json({ error: "Too many attempts" }, 429)
  }

  const cookie = parseCookies(request.headers.get("Cookie"))
  const sessionId = cookie["__session"]
  if (sessionId) {
    try {
      await deleteSession(env.DB, sessionId)
    } catch (err) {
      console.error("[auth/signout] failed to delete session:", err)
    }
  }
  return json({ ok: true }, 200, {
    "Set-Cookie": "__session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
  })
}

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  })
}
