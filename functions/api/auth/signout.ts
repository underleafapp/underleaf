import { deleteSession, parseCookies } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { getCorsHeaders, json } from "../utils/response"
import type { ApiEnv, SessionStoreEnv } from "../types/environment"

type Env = ApiEnv & SessionStoreEnv

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 10, 60, "auth")
  if (limited) {
    return json({ error: "Too many attempts" }, 429, cors)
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
    ...cors,
    "Set-Cookie": "__session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
  })
}

export const onRequestOptions: PagesFunction<Env> = async (context) => new Response(null, {
  headers: getCorsHeaders(context.request.headers.get("Origin")),
})
