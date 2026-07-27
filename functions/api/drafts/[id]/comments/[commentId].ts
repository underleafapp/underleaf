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

export const onRequestPatch: PagesFunction<Env> = async (context) => {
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
  const commentId = params.commentId as string
  if (!draftId || !commentId) return json({ error: "Missing draft or comment id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) return json({ error: "Draft not found" }, 404, cors)

  try {
    const body = await request.json() as { content?: string; resolve?: boolean }
    const now = Math.floor(Date.now() / 1000)

    if (body.content !== undefined) {
      const comment = await env.DB.prepare(
        "SELECT author_id FROM draft_comments WHERE id = ? AND draft_id = ?"
      ).bind(commentId, draftId).first<{ author_id: string }>()

      if (!comment) return json({ error: "Comment not found" }, 404, cors)
      if (comment.author_id !== userId) {
        return json({ error: "Only the comment author can edit the content" }, 403, cors)
      }

      await env.DB.prepare(
        "UPDATE draft_comments SET content = ?, updated_at = ? WHERE id = ?"
      ).bind(body.content.trim(), now, commentId).run()
    }

    if (body.resolve !== undefined) {
      const { allowed: canEditDraft } = await requireDraftAccess(env.DB, draftId, userId, "edit", xUserId)
      const comment = await env.DB.prepare(
        "SELECT author_id FROM draft_comments WHERE id = ? AND draft_id = ?"
      ).bind(commentId, draftId).first<{ author_id: string }>()

      if (!comment) return json({ error: "Comment not found" }, 404, cors)

      const isAuthor = comment.author_id === userId
      if (!canEditDraft && !isAuthor) {
        return json({ error: "Only the comment author or users with edit access can resolve comments" }, 403, cors)
      }

      if (body.resolve) {
        await env.DB.prepare(
          "UPDATE draft_comments SET resolved_at = ?, resolved_by = ?, updated_at = ? WHERE id = ?"
        ).bind(now, userId, now, commentId).run()
      } else {
        await env.DB.prepare(
          "UPDATE draft_comments SET resolved_at = NULL, resolved_by = NULL, updated_at = ? WHERE id = ?"
        ).bind(now, commentId).run()
      }
    }

    return json({ success: true }, 200, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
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
  const commentId = params.commentId as string
  if (!draftId || !commentId) return json({ error: "Missing draft or comment id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) return json({ error: "Draft not found" }, 404, cors)

  try {
    const comment = await env.DB.prepare(
      "SELECT author_id FROM draft_comments WHERE id = ? AND draft_id = ?"
    ).bind(commentId, draftId).first<{ author_id: string }>()

    if (!comment) return json({ error: "Comment not found" }, 404, cors)

    const isAuthor = userId === comment.author_id
    const { allowed: canEditDraft } = await requireDraftAccess(env.DB, draftId, userId, "edit", xUserId)
    if (!isAuthor && !canEditDraft) {
      return json({ error: "Only the comment author or users with edit access can delete comments" }, 403, cors)
    }

    await env.DB.prepare(
      "DELETE FROM draft_comments WHERE id = ?"
    ).bind(commentId).run()

    return json({ success: true }, 200, cors)
  } catch (err) {
    return json({ error: "Internal server error" }, 500, cors)
  }
}
