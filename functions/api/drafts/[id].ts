import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

function r2Key(userId: string, draftId: string): string {
  return `drafts/${userId}/${draftId}/draft.json`
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.AGENT_SESSIONS, ip, 120, 60, "drafts")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  try {
    const obj = await env.RELEASES_BUCKET.get(r2Key(userId, draftId))
    if (!obj) return json({ error: "Draft not found" }, 404, cors)

    const data = await obj.json()
    return json(data, 200, cors)
  } catch (err) {
    logger.error("Failed to get draft", { error: err instanceof Error ? err.message : String(err), draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.AGENT_SESSIONS, ip, 30, 60, "drafts")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  try {
    const body = await request.json() as Record<string, unknown>

    if (!body.title && !body.blocks) {
      return json({ error: "Missing required fields: title, blocks" }, 400, cors)
    }

    const blocks = Array.isArray(body.blocks) ? body.blocks : []
    const now = Date.now()

    await env.RELEASES_BUCKET.put(r2Key(userId, draftId), JSON.stringify(body), {
      httpMetadata: { contentType: "application/json" },
    })

    await env.DB.prepare(
      `INSERT INTO drafts (id, user_id, title, updated_at, block_count, selected_id, pdf_options, template, agent_session_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         title = excluded.title,
         updated_at = excluded.updated_at,
         block_count = excluded.block_count,
         selected_id = excluded.selected_id,
         pdf_options = excluded.pdf_options,
         template = excluded.template,
         agent_session_id = excluded.agent_session_id`
    ).bind(
      draftId,
      userId,
      String(body.title ?? "Untitled"),
      now,
      blocks.length,
      String(body.selectedId ?? ""),
      JSON.stringify(body.pdfOptions ?? {}),
      body.template ? String(body.template) : null,
      body.agentSessionId ? String(body.agentSessionId) : null,
      now,
    ).run()

    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to save draft", { error: err instanceof Error ? err.message : String(err), draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.AGENT_SESSIONS, ip, 30, 60, "drafts")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  try {
    // Delete all images for this draft
    const imagePrefix = `drafts/${userId}/${draftId}/images/`
    let cursor: string | undefined
    do {
      const listed = await env.RELEASES_BUCKET.list({ prefix: imagePrefix, cursor, limit: 1000 })
      if (listed.objects.length > 0) {
        await env.RELEASES_BUCKET.delete(listed.objects.map(o => o.key))
      }
      cursor = listed.cursor
    } while (cursor)

    // Delete draft JSON
    await env.RELEASES_BUCKET.delete(r2Key(userId, draftId))

    // Delete D1 index
    await env.DB.prepare("DELETE FROM drafts WHERE id = ? AND user_id = ?").bind(draftId, userId).run()

    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete draft", { error: err instanceof Error ? err.message : String(err), draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}