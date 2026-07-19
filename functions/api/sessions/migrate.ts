import { getSessionUser } from "../utils/auth"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const result = await getSessionUser(request, env)
  if (!result) {
    return new Response(JSON.stringify({ error: "Not authenticated" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    })
  }

  const body = await request.json() as { anonymousId?: string }
  const anonymousId = body.anonymousId
  if (!anonymousId) {
    return new Response(JSON.stringify({ error: "Missing anonymousId" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }

  const d1UserId = result.user.id
  if (anonymousId === d1UserId) {
    return new Response(JSON.stringify({ ok: true, migrated: 0 }), {
      headers: { "Content-Type": "application/json" },
    })
  }

  const listResult = await env.AGENT_SESSIONS.list({ prefix: `${anonymousId}:`, limit: 100 })
  let migrated = 0

  for (const key of listResult.keys) {
    const sessionId = key.name.slice(anonymousId.length + 1)
    const newKey = `${d1UserId}:${sessionId}`

    // Check if session already exists under the new key
    const existing = await env.AGENT_SESSIONS.get(newKey, "json")
    if (existing) continue

    const value = await env.AGENT_SESSIONS.get(key.name, "json")
    if (!value) continue

    await env.AGENT_SESSIONS.put(newKey, value)
    await env.AGENT_SESSIONS.delete(key.name)
    migrated++
  }

  return new Response(JSON.stringify({ ok: true, migrated }), {
    headers: { "Content-Type": "application/json" },
  })
}
