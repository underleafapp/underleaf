import { getSessionUser } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/cors"
import { ensureDraftIndexed, requireDraftAccess } from "../../../utils/permissions"
import { isRateLimited } from "../../../utils/rate-limit"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "comments")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) return json({ error: "Draft not found" }, 404, cors)

  const { allowed } = await requireDraftAccess(env.DB, draftId, userId, "view", xUserId)
  if (!allowed) return json({ error: "Draft not found" }, 404, cors)

  try {
    const url = new URL(request.url)
    const blockId = url.searchParams.get("block_id")
    const since = url.searchParams.get("since")

    let query = `SELECT c.id, c.draft_id, c.block_id, c.parent_id, c.author_id, c.content,
                        c.resolved_at, c.resolved_by, c.created_at, c.updated_at,
                        u.name as author_name, u.email as author_email, u.avatar_url as author_avatar_url
                 FROM draft_comments c
                 LEFT JOIN users u ON c.author_id = u.id
                 WHERE c.draft_id = ?`
    const binds: unknown[] = [draftId]

    if (blockId) {
      query += ` AND c.block_id = ?`
      binds.push(blockId)
    }
    if (since) {
      query += ` AND c.created_at > ?`
      binds.push(parseInt(since, 10))
    }

    query += ` ORDER BY c.created_at ASC`

    const rows = await env.DB.prepare(query).bind(...binds).all<{
      id: string; draft_id: string; block_id: string | null; parent_id: string | null
      author_id: string; content: string
      resolved_at: number | null; resolved_by: string | null
      created_at: number; updated_at: number
      author_name: string | null; author_email: string | null; author_avatar_url: string | null
    }>()

    const comments = (rows.results ?? []).map(r => ({
      id: r.id,
      draftId: r.draft_id,
      blockId: r.block_id,
      parentId: r.parent_id,
      author: {
        id: r.author_id,
        name: r.author_name,
        email: r.author_email,
        avatarUrl: r.author_avatar_url,
      },
      content: r.content,
      resolvedAt: r.resolved_at,
      resolvedBy: r.resolved_by,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }))

    return json({ comments }, 200, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "comments")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) return json({ error: "Draft not found" }, 404, cors)

  const { allowed } = await requireDraftAccess(env.DB, draftId, userId, "comment", xUserId)
  if (!allowed) return json({ error: "You do not have permission to comment on this draft" }, 403, cors)

  try {
    const body = await request.json() as { blockId?: string; parentId?: string; content: string }
    if (!body.content || !body.content.trim()) {
      return json({ error: "Comment content is required" }, 400, cors)
    }

    if (body.parentId) {
      const parent = await env.DB.prepare(
        "SELECT id FROM draft_comments WHERE id = ? AND draft_id = ?"
      ).bind(body.parentId, draftId).first<{ id: string }>()
      if (!parent) {
        return json({ error: "Parent comment not found" }, 404, cors)
      }
    }

    const commentId = crypto.randomUUID()
    const now = Math.floor(Date.now() / 1000)

    await env.DB.prepare(
      `INSERT INTO draft_comments (id, draft_id, block_id, parent_id, author_id, content, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(commentId, draftId, body.blockId ?? null, body.parentId ?? null, userId, body.content.trim(), now, now).run()

    const comment = await env.DB.prepare(
      `SELECT c.id, c.draft_id, c.block_id, c.parent_id, c.author_id, c.content,
              c.resolved_at, c.resolved_by, c.created_at, c.updated_at,
              u.name as author_name, u.email as author_email, u.avatar_url as author_avatar_url
       FROM draft_comments c
       LEFT JOIN users u ON c.author_id = u.id
       WHERE c.id = ?`
    ).bind(commentId).first<{
      id: string; draft_id: string; block_id: string | null; parent_id: string | null
      author_id: string; content: string
      resolved_at: number | null; resolved_by: string | null
      created_at: number; updated_at: number
      author_name: string | null; author_email: string | null; author_avatar_url: string | null
    }>()

    return json({
      comment: {
        id: comment!.id,
        draftId: comment!.draft_id,
        blockId: comment!.block_id,
        parentId: comment!.parent_id,
        author: {
          id: comment!.author_id,
          name: comment!.author_name,
          email: comment!.author_email,
          avatarUrl: comment!.author_avatar_url,
        },
        content: comment!.content,
        resolvedAt: comment!.resolved_at,
        resolvedBy: comment!.resolved_by,
        createdAt: comment!.created_at,
        updatedAt: comment!.updated_at,
      },
    }, 201, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}
