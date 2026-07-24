import { getSessionUser } from "../utils/auth"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
}

interface SessionData {
  id: string
  messages: unknown[]
  blocks: unknown[]
  title: string
  pdfOptions: Record<string, unknown>
  status: string
  updatedAt: number
}

const MAX_RETRIES = 3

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

  const listResult = await env.AGENT_SESSIONS.list({ prefix: `${anonymousId}::`, limit: 100 })
  let migrated = 0

  for (const key of listResult.keys) {
    const sessionId = key.name.slice(anonymousId.length + 2)
    const newKey = `${d1UserId}::${sessionId}`

    let retries = 0
    while (retries < MAX_RETRIES) {
      // Check if session already exists under the new key
      const existing = await env.AGENT_SESSIONS.get(newKey, "json") as SessionData | null
      if (existing) break

      // Read the current value from the anonymous key
      const value = await env.AGENT_SESSIONS.get(key.name, "json") as SessionData | null
      if (!value) break

      // Write to the authenticated key first
      await env.AGENT_SESSIONS.put(newKey, JSON.stringify(value), {
        metadata: { updatedAt: value.updatedAt ?? Date.now() },
      })

      // Delete the anonymous key
      await env.AGENT_SESSIONS.delete(key.name)

      // Verify: check if anonymous key was re-created by a concurrent agent loop
      const recreated = await env.AGENT_SESSIONS.get(key.name, "json") as SessionData | null
      if (!recreated) {
        // Success — anonymous key is gone
        migrated++
        break
      }

      // Anonymous session was re-created (agent loop saved after our read).
      // Compare updatedAt: if the recreated session is newer, copy it too
      if (recreated.updatedAt > value.updatedAt) {
        // The recreated session has new data. Check if it already exists
        const alreadyMigrated = await env.AGENT_SESSIONS.get(newKey, "json") as SessionData | null
        if (alreadyMigrated && alreadyMigrated.updatedAt >= recreated.updatedAt) {
          // Our migrated copy is already up to date
          await env.AGENT_SESSIONS.delete(key.name).catch(() => {})
          migrated++
          break
        }
        // Copy the recreated version and try again
        retries++
        continue
      }

      // Recreated session is older or same — our copy is fine, clean up
      await env.AGENT_SESSIONS.delete(key.name).catch(() => {})
      migrated++
      break
    }
  }

  return new Response(JSON.stringify({ ok: true, migrated }), {
    headers: { "Content-Type": "application/json" },
  })
}
