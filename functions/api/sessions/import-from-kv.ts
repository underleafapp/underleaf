import { getSessionUser } from "../utils/auth"
import type { Logger } from "../utils/logger"

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context

  const result = await getSessionUser(request, env).catch(() => null)
  let userId: string
  if (result) {
    userId = result.user.id
  } else {
    userId = request.headers.get("x-user-id") ?? ""
    if (!userId) {
      return new Response(JSON.stringify({ error: "Not authenticated" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    }
  }

  try {
    let cursor: string | undefined
    let imported = 0
    const seen = new Set<string>()
    const errors: string[] = []

    do {
      const list = await env.AGENT_SESSIONS.list({ cursor, limit: 1000 })
      cursor = list.cursor

      for (const key of list.keys) {
        if (key.name.startsWith("ratelimit:") || key.name.startsWith("templates:")) continue

        const value = await env.AGENT_SESSIONS.get(key.name, "json") as Record<string, unknown> | null
        if (!value || !value.id) continue

        const dedupKey = `${value.id}::${value.updatedAt}`
        if (seen.has(dedupKey)) continue
        seen.add(dedupKey)

        const parts = key.name.split("::")
        const userId = parts[0]
        const id = String(value.id)
        const draftId = value.draftId ? String(value.draftId) : null

        const messages = JSON.stringify(value.messages ?? [])
        const blocks = JSON.stringify(value.blocks ?? [])
        const pdfOptions = JSON.stringify(value.pdfOptions ?? {})
        const blockDefaults = value.blockDefaults ? JSON.stringify(value.blockDefaults) : null
        const title = String(value.title ?? "Untitled Chat")
        const status = String(value.status ?? "active")
        const updatedAt = typeof value.updatedAt === "number" ? Math.floor(value.updatedAt / 1000) : Math.floor(Date.now() / 1000)
        const createdAt = updatedAt

        try {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO chat_sessions (id, user_id, draft_id, title, messages, blocks, pdf_options, block_defaults, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(id, userId, draftId, title, messages, blocks, pdfOptions, blockDefaults, status, createdAt, updatedAt).run()
          imported++
        } catch (e) {
          errors.push(`Failed to import ${key.name}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    } while (cursor)

    logger.info("KV→D1 session import complete", { imported, errors: errors.length })

    return new Response(JSON.stringify({ ok: true, imported, errors: errors.length > 0 ? errors : undefined }), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    logger.error("KV→D1 import failed", { error: err instanceof Error ? err.message : String(err) })
    return new Response(JSON.stringify({ error: "Import failed" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    })
  }
}
