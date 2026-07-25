import { getSessionUser } from "../utils/auth"

interface Env {
  DB: D1Database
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

  const { meta } = await env.DB.prepare(
    "UPDATE chat_sessions SET user_id = ? WHERE user_id = ?"
  ).bind(d1UserId, anonymousId).run()

  return new Response(JSON.stringify({ ok: true, migrated: meta.changes ?? 0 }), {
    headers: { "Content-Type": "application/json" },
  })
}
