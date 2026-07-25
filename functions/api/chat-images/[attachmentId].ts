import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  RELEASES_BUCKET: R2Bucket
}

const MAX_FILE_SIZE = 20 * 1024 * 1024

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const { limited } = await isRateLimited(env.DB, request.headers.get("CF-Connecting-IP") ?? "unknown", 60, 60, "chat-images")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const attachmentId = params.attachmentId as string
  if (!attachmentId) return json({ error: "Missing attachment id" }, 400, cors)

  const contentType = request.headers.get("Content-Type") ?? "application/octet-stream"
  if (!contentType.startsWith("image/")) {
    return json({ error: "Content-Type must be an image type" }, 400, cors)
  }

  const blob = await request.blob()
  if (blob.size > MAX_FILE_SIZE) {
    return json({ error: "File too large (max 20MB)" }, 413, cors)
  }

  const key = `chat-images/${attachmentId}`

  try {
    await env.RELEASES_BUCKET.put(key, blob, {
      httpMetadata: { contentType },
    })

    return json({ url: `/api/chat-images/${attachmentId}` }, 200, cors)
  } catch (err) {
    logger.error("Failed to upload chat image", { error: err instanceof Error ? err.message : String(err), attachmentId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const attachmentId = params.attachmentId as string
  if (!attachmentId) return json({ error: "Missing attachment id" }, 400, cors)

  const key = `chat-images/${attachmentId}`

  try {
    const obj = await env.RELEASES_BUCKET.get(key)
    if (!obj) return json({ error: "Image not found" }, 404, cors)

    return new Response(obj.body, {
      headers: {
        "Content-Type": obj.httpMetadata?.contentType ?? "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        ...cors,
      },
    })
  } catch (err) {
    logger.error("Failed to get chat image", { error: err instanceof Error ? err.message : String(err), attachmentId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
