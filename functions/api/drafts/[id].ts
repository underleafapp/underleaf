import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { ensureDraftIndexed, requireDraftAccess } from "../utils/permissions"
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
  const { limited } = await isRateLimited(env.DB, ip, 120, 60, "drafts")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  try {
    const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
    if (!ownerId) {
      return json({ error: "Draft not found" }, 404, cors)
    }

    const { access } = await requireDraftAccess(env.DB, draftId, userId, "view", xUserId)

    const draftRow = await env.DB.prepare(
      "SELECT version FROM drafts WHERE id = ?"
    ).bind(draftId).first<{ version: number }>()

    const obj = await env.RELEASES_BUCKET.get(r2Key(ownerId, draftId))
    if (!obj) return json({ error: "Draft not found" }, 404, cors)

    const data = await obj.json() as Record<string, unknown>
    return json({ ...data, _permission: access, _version: draftRow?.version ?? 1 }, 200, cors)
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
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "drafts")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) {
    const { allowed, access } = await requireDraftAccess(env.DB, draftId, userId, "edit", xUserId)
    if (!allowed && access !== "none") {
      // "view"/"comment" access means draft exists but user can't edit
      return json({ error: "You only have view/comment access to this draft" }, 403, cors)
    }
    // "none" access + no ownerId = first-time save — let it through to the upsert
  }

  const effectiveOwnerId = ownerId ?? userId

  try {
    const body = await request.json() as Record<string, unknown>

    if (!body.title && !body.blocks) {
      return json({ error: "Missing required fields: title, blocks" }, 400, cors)
    }

    const blocks = Array.isArray(body.blocks) ? body.blocks : []
    const now = Date.now()

    const clientVersion = typeof body.clientVersion === "number" ? body.clientVersion : null
    if (clientVersion !== null) {
      const current = await env.DB.prepare(
        "SELECT version, user_id FROM drafts WHERE id = ?"
      ).bind(draftId).first<{ version: number; user_id: string }>()

      if (current && current.version !== clientVersion) {
        return json({
          error: "Version conflict",
          currentVersion: current.version,
          message: "This draft has been modified by someone else. Refresh to see the latest changes.",
        }, 409, cors)
      }
    }

    await env.RELEASES_BUCKET.put(r2Key(effectiveOwnerId, draftId), JSON.stringify(body), {
      httpMetadata: { contentType: "application/json" },
    })

    const result = await env.DB.prepare(
      `INSERT INTO drafts (id, user_id, title, updated_at, block_count, selected_id, pdf_options, template, agent_session_id, created_at, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
       ON CONFLICT (id) DO UPDATE SET
         title = excluded.title,
         updated_at = excluded.updated_at,
         block_count = excluded.block_count,
         selected_id = excluded.selected_id,
         pdf_options = excluded.pdf_options,
         template = excluded.template,
         agent_session_id = excluded.agent_session_id,
         version = version + 1`
    ).bind(
      draftId,
      effectiveOwnerId,
      String(body.title ?? "Untitled"),
      now,
      blocks.length,
      String(body.selectedId ?? ""),
      JSON.stringify(body.pdfOptions ?? {}),
      body.template ? String(body.template) : null,
      body.agentSessionId ? String(body.agentSessionId) : null,
      now,
    ).run()

    const updated = await env.DB.prepare(
      "SELECT version FROM drafts WHERE id = ?"
    ).bind(draftId).first<{ version: number }>()

    return json({ success: true, version: updated?.version ?? 1 }, 200, cors)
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
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "drafts")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) return json({ error: "Draft not found" }, 404, cors)
  if (ownerId !== userId && ownerId !== xUserId) {
    return json({ error: "Only the draft owner can delete" }, 403, cors)
  }

  try {
    const imagePrefix = `drafts/${ownerId}/${draftId}/images/`
    let cursor: string | undefined
    do {
      const listed = await env.RELEASES_BUCKET.list({ prefix: imagePrefix, cursor, limit: 1000 })
      if (listed.objects.length > 0) {
        await env.RELEASES_BUCKET.delete(listed.objects.map(o => o.key))
      }
      cursor = listed.cursor
    } while (cursor)

    await env.RELEASES_BUCKET.delete(r2Key(ownerId, draftId))

    await env.DB.prepare("DELETE FROM drafts WHERE id = ? AND user_id = ?").bind(draftId, ownerId).run()
    await env.DB.prepare("DELETE FROM draft_shares WHERE draft_id = ?").bind(draftId).run()
    await env.DB.prepare("DELETE FROM draft_comments WHERE draft_id = ?").bind(draftId).run()

    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete draft", { error: err instanceof Error ? err.message : String(err), draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
