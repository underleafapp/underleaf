import { getSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/cors"

interface Env {
  DB: D1Database
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const result = await getSessionUser(request, env)
  if (!result) {
    console.log("[Auth Me] Unauthenticated request (no valid session cookie found)")
    return new Response(JSON.stringify({ user: null }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
  console.log(`[Auth Me] User authenticated: ${result.user.email} (id: ${result.user.id})`)
  return new Response(JSON.stringify({ user: result.user }), {
    headers: { "Content-Type": "application/json", ...cors },
  })
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, {
    headers: getCorsHeaders(context.request.headers.get("Origin")),
  })
}
