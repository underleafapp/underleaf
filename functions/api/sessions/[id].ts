import { isRateLimited } from "../utils/rate-limit"
import { getSessionUser } from "../utils/auth"

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, params, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60) },
    })
  }

  const id = params.id as string

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  let userId: string
  if (sessionUser) {
    userId = sessionUser.user.id
  } else {
    userId = request.headers.get("x-user-id") ?? ""
    if (!userId) {
      return new Response(JSON.stringify({ error: "Missing x-user-id header" }), { status: 400 })
    }
  }

  try {
    const data = await env.AGENT_SESSIONS.get(`${userId}::${id}`, "json")
    if (!data) {
      return new Response(JSON.stringify({ error: "Session not found" }), { status: 404 })
    }
    return new Response(JSON.stringify(data), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error"
    return new Response(JSON.stringify({ error: message }), { status: 500 })
  }
}
