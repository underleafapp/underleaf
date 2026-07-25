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

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "shares")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) return json({ error: "Draft not found" }, 404, cors)

  try {
    const rows = await env.DB.prepare(
      `SELECT s.id, s.draft_id, s.shared_with_user_id, s.permission, s.token, s.expires_at, s.created_at,
              u.name as user_name, u.email as user_email, u.avatar_url as user_avatar_url
       FROM draft_shares s
       LEFT JOIN users u ON s.shared_with_user_id = u.id
       WHERE s.draft_id = ?
       ORDER BY s.created_at DESC`
    ).bind(draftId).all<{
      id: string; draft_id: string; shared_with_user_id: string | null
      permission: string; token: string | null; expires_at: number | null
      created_at: number; user_name: string | null; user_email: string | null
      user_avatar_url: string | null
    }>()

    const shares = (rows.results ?? []).map(r => ({
      id: r.id,
      draftId: r.draft_id,
      userId: r.shared_with_user_id,
      permission: r.permission,
      token: r.token,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
      user: r.shared_with_user_id ? {
        id: r.shared_with_user_id,
        name: r.user_name,
        email: r.user_email,
        avatarUrl: r.user_avatar_url,
      } : null,
    }))

    return json({ shares }, 200, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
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
  if (!ownerId) return json({ error: "Draft not found" }, 404, cors)
  if (ownerId !== userId && ownerId !== xUserId) {
    return json({ error: "Only the draft owner can manage shares" }, 403, cors)
  }

  try {
    const body = await request.json() as { email?: string; permission?: string }
    const permission = body.permission ?? "view"
    if (!["view", "comment", "edit"].includes(permission)) {
      return json({ error: "Invalid permission. Must be view, comment, or edit" }, 400, cors)
    }

    if (!body.email) {
      return json({ error: "Email is required" }, 400, cors)
    }

    const targetUser = await env.DB.prepare(
      "SELECT id FROM users WHERE email = ? AND deleted_at IS NULL"
    ).bind(body.email).first<{ id: string }>()

    if (!targetUser) {
      return json({ error: "User not found. They must sign in to Underleaf first." }, 404, cors)
    }

    if (targetUser.id === userId) {
      return json({ error: "Cannot share a draft with yourself" }, 400, cors)
    }

    const existing = await env.DB.prepare(
      `SELECT id FROM draft_shares WHERE draft_id = ? AND shared_with_user_id = ? AND (expires_at IS NULL OR expires_at > unixepoch())`
    ).bind(draftId, targetUser.id).first<{ id: string }>()

    if (existing) {
      await env.DB.prepare(
        `UPDATE draft_shares SET permission = ?, updated_at = unixepoch() WHERE id = ?`
      ).bind(permission, existing.id).run()
      return json({ success: true, updated: true }, 200, cors)
    }

    const shareId = crypto.randomUUID()
    const now = Math.floor(Date.now() / 1000)

    await env.DB.prepare(
      `INSERT INTO draft_shares (id, draft_id, owner_id, shared_with_user_id, permission, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(shareId, draftId, ownerId, targetUser.id, permission, now, now).run()

    return json({ success: true, shareId }, 201, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}
