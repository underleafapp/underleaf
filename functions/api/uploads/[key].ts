import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import type { Logger } from "../utils/logger"

const UPLOAD_TYPES = ["draft-image", "chat-image"] as const
type UploadType = (typeof UPLOAD_TYPES)[number]

const MAX_FILE_SIZE = 20 * 1024 * 1024

function isValidUploadType(val: string | null): val is UploadType {
  return UPLOAD_TYPES.includes(val as UploadType)
}

interface Env {
  DB: D1Database
  RELEASES_BUCKET: R2Bucket
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "uploads")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const key = params.key as string
  if (!key) return json({ error: "Missing upload key" }, 400, cors)

  const uploadType = request.headers.get("x-upload-type") ?? ""
  if (!isValidUploadType(uploadType)) {
    return json({ error: `Invalid upload type. Must be one of: ${UPLOAD_TYPES.join(", ")}` }, 400, cors)
  }

  const contentType = request.headers.get("Content-Type") ?? "application/octet-stream"
  if (!contentType.startsWith("image/")) {
    return json({ error: "Content-Type must be an image type" }, 400, cors)
  }
  if (contentType.startsWith("image/heic") || contentType.startsWith("image/heif")) {
    return json({ error: "HEIC/HEIF images are not supported. Please convert to JPEG or PNG before uploading." }, 415, cors)
  }

  const contentLength = request.headers.get("Content-Length")
  if (contentLength && parseInt(contentLength, 10) > MAX_FILE_SIZE) {
    return json({ error: "File too large (max 20MB)" }, 413, cors)
  }

  const blob = await request.blob()
  if (blob.size > MAX_FILE_SIZE) {
    return json({ error: "File too large (max 20MB)" }, 413, cors)
  }

  const filename = request.headers.get("x-filename") ?? "image"

  try {
    let storageKey: string
    let draftId = ""
    if (uploadType === "chat-image") {
      storageKey = `chat-images/${key}`
    } else {
      draftId = request.headers.get("x-draft-id") ?? ""
      if (!draftId) return json({ error: "Missing x-draft-id header for draft-image upload" }, 400, cors)
      storageKey = `drafts/${userId}/${draftId}/images/${key}`
    }

    const httpMetadata: R2HTTPMetadata = {
      contentType,
      contentDisposition: `inline; filename="${filename}"`,
    }

    await env.RELEASES_BUCKET.put(storageKey, blob, { httpMetadata })

    const url = uploadType === "chat-image"
      ? `/api/uploads/${key}?type=chat-image`
      : `/api/uploads/${key}?type=draft-image&draftId=${draftId}&uid=${userId}`

    return json({ success: true, url, contentType, key: storageKey }, 200, cors)
  } catch (err) {
    logger.error("Failed to upload file", { error: err instanceof Error ? err.message : String(err), key, uploadType })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const key = params.key as string
  if (!key) return json({ error: "Missing upload key" }, 400, cors)

  const url = new URL(request.url)
  const uploadType = (url.searchParams.get("type") ?? "") as UploadType
  if (!isValidUploadType(uploadType)) {
    return json({ error: `Missing or invalid 'type' query param. Must be one of: ${UPLOAD_TYPES.join(", ")}` }, 400, cors)
  }

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 120, 60, "uploads")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  try {
    let storageKey: string
    if (uploadType === "chat-image") {
      storageKey = `chat-images/${key}`
    } else {
      const uid = url.searchParams.get("uid") ?? request.headers.get("x-user-id")
      const draftId = url.searchParams.get("draftId") ?? request.headers.get("x-draft-id")
      if (!uid) return json({ error: "Missing 'uid' query param for draft image access" }, 400, cors)
      if (!draftId) return json({ error: "Missing 'draftId' query param for draft image access" }, 400, cors)
      storageKey = `drafts/${uid}/${draftId}/images/${key}`
    }

    const obj = await env.RELEASES_BUCKET.get(storageKey)
    if (!obj) return json({ error: "File not found" }, 404, cors)

    const headers = new Headers({
      "Content-Type": obj.httpMetadata?.contentType ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      ...cors,
    })

    const disposition = obj.httpMetadata?.contentDisposition
    const filename = disposition
      ? disposition.split("filename=")[1]?.replace(/"/g, "") ?? "file"
      : "file"

    headers.set("x-filename", filename)

    return new Response(obj.body, { headers })
  } catch (err) {
    logger.error("Failed to get upload", { error: err instanceof Error ? err.message : String(err), key, uploadType })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
