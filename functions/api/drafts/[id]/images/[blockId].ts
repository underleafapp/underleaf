import { getSessionUser } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/cors"
import { isRateLimited } from "../../../utils/rate-limit"
import type { Logger } from "../../../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

function r2ImageKey(userId: string, draftId: string, blockId: string): string {
  return `drafts/${userId}/${draftId}/images/${blockId}`
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const { limited } = await isRateLimited(env.DB, request.headers.get("CF-Connecting-IP") ?? "unknown", 120, 60, "draft-images")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const url = new URL(request.url)
  const uidParam = url.searchParams.get("uid")
  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (uidParam ?? request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  const blockId = params.blockId as string
  if (!draftId || !blockId) return json({ error: "Missing draft id or block id" }, 400, cors)

  try {
    const obj = await env.RELEASES_BUCKET.get(r2ImageKey(userId, draftId, blockId))
    if (!obj) return json({ error: "Image not found" }, 404, cors)

    const headers = new Headers({
      "Content-Type": obj.httpMetadata?.contentType ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      ...cors,
    })

    const filename = obj.httpMetadata?.contentDisposition
      ? obj.httpMetadata.contentDisposition.split("filename=")[1]?.replace(/"/g, "") ?? "image"
      : "image"

    headers.set("x-filename", filename)

    return new Response(obj.body, { headers })
  } catch (err) {
    logger.error("Failed to get image", { error: err instanceof Error ? err.message : String(err), draftId, blockId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const { limited } = await isRateLimited(env.DB, request.headers.get("CF-Connecting-IP") ?? "unknown", 60, 60, "draft-images")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  const blockId = params.blockId as string
  if (!draftId || !blockId) return json({ error: "Missing draft id or block id" }, 400, cors)

  try {
    const contentType = request.headers.get("Content-Type") ?? "application/octet-stream"
    const filename = request.headers.get("x-filename") ?? "image"
    const blob = await request.blob()

    await env.RELEASES_BUCKET.put(r2ImageKey(userId, draftId, blockId), blob, {
      httpMetadata: {
        contentType,
        contentDisposition: `inline; filename="${filename}"`,
      },
    })

    const imageUrl = `/api/drafts/${draftId}/images/${blockId}`
    return json({ success: true, url: imageUrl }, 200, cors)
  } catch (err) {
    logger.error("Failed to upload image", { error: err instanceof Error ? err.message : String(err), draftId, blockId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}