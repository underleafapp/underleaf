import { isRateLimited } from "../utils/rate-limit"
import { getSessionUser } from "../utils/auth"

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const limited = await isRateLimited(env.AGENT_SESSIONS, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded" }), {
      status: 429,
      headers: { "Content-Type": "application/json" },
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
    const listResult = await env.AGENT_SESSIONS.list({ prefix: `${userId}:`, limit: 50 })
    const sessions = []
    
    // Fetch values to get the title
    const keys = listResult.keys.slice(0, 10)
    const fetches = keys.map(k => env.AGENT_SESSIONS.get(k.name, "json"))
    const results = await Promise.all(fetches)
    
    for (let i = 0; i < keys.length; i++) {
      const data = results[i] as any
      if (data) {
        sessions.push({
          id: data.id || keys[i].name.replace(`${userId}:`, ""),
          title: data.title || "Untitled Session",
        })
      }
    }
    
    return new Response(JSON.stringify(sessions), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 })
  }
}
