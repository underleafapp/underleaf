import { isRateLimited } from "../utils/rate-limit"
import { getSessionUser } from "../utils/auth"

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
}

interface SessionListItem {
  id: string
  title: string
  updatedAt: number
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60) },
    })
  }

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
    const listResult = await env.AGENT_SESSIONS.list({ prefix: `${userId}::`, limit: 50 })
    const sessions: SessionListItem[] = []

    const keys = listResult.keys.slice(0, 20)
    const fetches = keys.map(k => env.AGENT_SESSIONS.get(k.name, "json"))
    const results = await Promise.all(fetches)

    for (let i = 0; i < keys.length; i++) {
      const data = results[i] as Record<string, unknown> | null
      if (data) {
        sessions.push({
          id: (data.id as string) || keys[i].name.replace(`${userId}::`, ""),
          title: (data.title as string) || "Untitled Session",
          updatedAt: (data.updatedAt as number) || 0,
        })
      }
    }

    sessions.sort((a, b) => b.updatedAt - a.updatedAt)

    return new Response(JSON.stringify(sessions), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error"
    return new Response(JSON.stringify({ error: message }), { status: 500 })
  }
}
