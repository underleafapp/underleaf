import { getSessionUser } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/cors"
import { isRateLimited } from "../../../utils/rate-limit"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

function r2Key(userId: string, draftId: string): string {
  return `drafts/${userId}/${draftId}/draft.json`
}

async function ensureDraftIndexed(
  db: D1Database,
  bucket: R2Bucket,
  draftId: string,
  ...userIds: string[]
): Promise<string | null> {
  for (const uid of userIds) {
    if (!uid) continue
    const existing = await db.prepare("SELECT user_id FROM drafts WHERE id = ?").bind(draftId).first<{ user_id: string }>()
    if (existing) return existing.user_id

    const obj = await bucket.get(r2Key(uid, draftId))
    if (obj) {
      const data = await obj.json() as Record<string, unknown>
      const blocks = Array.isArray(data.blocks) ? data.blocks : []
      const now = Date.now()
      await db.prepare(
        `INSERT INTO drafts (id, user_id, title, updated_at, block_count, selected_id, pdf_options, template, agent_session_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET user_id = excluded.user_id`
      ).bind(
        draftId, uid,
        String(data.title ?? "Untitled"), now, blocks.length,
        String(data.selectedId ?? ""),
        JSON.stringify(data.pdfOptions ?? {}),
        data.template ? String(data.template) : null,
        data.agentSessionId ? String(data.agentSessionId) : null,
        now,
      ).run()
      return uid
    }
  }
  return null
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "shares")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) return json({ error: "Draft not found. Try saving it to the cloud first." }, 404, cors)
  if (ownerId !== userId && ownerId !== xUserId) {
    return json({ error: "Only the draft owner can create share links" }, 403, cors)
  }

  try {
    const body = await request.json() as { permission?: string; expiresAt?: number | null }
    const permission = body.permission ?? "view"
    if (!["view", "comment", "edit"].includes(permission)) {
      return json({ error: "Invalid permission" }, 400, cors)
    }

    const existingLink = await env.DB.prepare(
      `SELECT id, token FROM draft_shares WHERE draft_id = ? AND shared_with_user_id IS NULL AND (expires_at IS NULL OR expires_at > unixepoch())`
    ).bind(draftId).first<{ id: string; token: string }>()

    if (existingLink) {
      const now = Math.floor(Date.now() / 1000)
      await env.DB.prepare(
        `UPDATE draft_shares SET permission = ?, expires_at = ?, updated_at = ? WHERE id = ?`
      ).bind(permission, body.expiresAt ?? null, now, existingLink.id).run()
      return json({ success: true, token: existingLink.token, permission }, 200, cors)
    }

    const shareId = crypto.randomUUID()
    const token = crypto.randomUUID()
    const now = Math.floor(Date.now() / 1000)

    await env.DB.prepare(
      `INSERT INTO draft_shares (id, draft_id, owner_id, shared_with_user_id, permission, token, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)`
    ).bind(shareId, draftId, ownerId, permission, token, body.expiresAt ?? null, now, now).run()

    return json({ success: true, token, permission }, 201, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "shares")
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
    return json({ error: "Only the draft owner can manage share links" }, 403, cors)
  }

  try {
    await env.DB.prepare(
      `DELETE FROM draft_shares WHERE draft_id = ? AND shared_with_user_id IS NULL`
    ).bind(draftId).run()
    return json({ success: true }, 200, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}
