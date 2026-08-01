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

  const { meta: chatChanges } = await env.DB.prepare(
    "UPDATE chat_sessions SET user_id = ? WHERE user_id = ?"
  ).bind(d1UserId, anonymousId).run()

  // Re-own images uploaded while anonymous so authenticated reads keep working
  // after signup (uploads are only served to their owner when a session exists).
  // Tolerate environments where the uploads table has not been migrated yet —
  // the chat migration must still succeed so signup is never blocked.
  let uploadChanges = 0
  try {
    const { meta } = await env.DB.prepare(
      "UPDATE uploads SET user_id = ? WHERE user_id = ?"
    ).bind(d1UserId, anonymousId).run()
    uploadChanges = meta.changes ?? 0
  } catch (err) {
    console.error("[migrate] failed to re-own upload rows:", err instanceof Error ? err.message : err)
  }

  const migrated = (chatChanges.changes ?? 0) + uploadChanges

  return new Response(JSON.stringify({ ok: true, migrated }), {
    headers: { "Content-Type": "application/json" },
  })
}
