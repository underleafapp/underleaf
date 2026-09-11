import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import { validateAttachmentSignature } from "../agent/media"
import type { ApiEnv, ObjectStorageEnv } from "../types/environment"
import { getLogger } from "../types/context"

const UPLOAD_TYPES = ["draft-image", "chat-image", "chat-attachment"] as const
type UploadType = (typeof UPLOAD_TYPES)[number]
const SAFE_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/tiff",
])

const MAX_FILE_SIZE = 20 * 1024 * 1024
const CLIENT_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^[a-zA-Z0-9_-]{21}$/i

function isValidUploadType(val: string | null): val is UploadType {
  return UPLOAD_TYPES.includes(val as UploadType)
}

function safeContentType(raw: string | undefined): string {
  const normalized = (raw ?? "").split(";", 1)[0].trim().toLowerCase()
  return SAFE_IMAGE_TYPES.has(normalized) ? normalized : "application/octet-stream"
}

// Filenames are embedded into R2 contentDisposition metadata and later echoed
// back as a response header on GET. Strip anything that could corrupt the
// stored value or make headers.set() throw on the read path (control
// characters, quotes), and cap the length so the stored metadata stays sane.
function sanitizeFilename(raw: string | null): string {
  const cleaned = (raw ?? "")
    .replace(/[\x00-\x1f\x7f"]/g, "")
    .trim()
    .slice(0, 100)
  return cleaned || "image"
}

type Env = ApiEnv & ObjectStorageEnv

interface UploadRow {
  id: string
  user_id: string
  r2_key: string
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const logger = getLogger(context)
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const ownerId = sessionUser.user.id

  const rateKey = ownerId || request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited } = await isRateLimited(env.DB, rateKey, 60, 60, "uploads")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const clientKey = params.key as string
  if (!clientKey) return json({ error: "Missing upload key" }, 400, cors)
  if (!CLIENT_KEY_RE.test(clientKey)) {
    return json({ error: "Invalid upload key" }, 400, cors)
  }

  const uploadType = request.headers.get("x-upload-type") ?? ""
  if (!isValidUploadType(uploadType)) {
    return json({ error: `Invalid upload type. Must be one of: ${UPLOAD_TYPES.join(", ")}` }, 400, cors)
  }

  const requestedContentType = request.headers.get("Content-Type") ?? "application/octet-stream"
  const contentType = requestedContentType.split(";", 1)[0].trim().toLowerCase()
  // SVG is an active document type and must not be accepted into an app-origin
  // capability URL. Keep the product's raster image formats explicit rather
  // than trusting a client-controlled image/* prefix.
  if (!SAFE_IMAGE_TYPES.has(contentType) && !(uploadType === "chat-attachment" && contentType === "application/pdf")) {
    return json({ error: "Only supported images and PDF attachments are accepted" }, 415, cors)
  }
  // Backstop for native HEIC support: the client transcodes decodable HEIC
  // to JPEG before uploading, so a raw HEIC here means the client couldn't
  // handle it — reject instead of storing an undecodable blob.
  if (contentType.startsWith("image/heic") || contentType.startsWith("image/heif")) {
    return json({ error: "HEIC/HEIF images are not supported. Please convert to JPEG or PNG before uploading." }, 415, cors)
  }

  const isChatUpload = uploadType === "chat-attachment" || uploadType === "chat-image"
  const maxAllowedSize = isChatUpload ? 8 * 1024 * 1024 : MAX_FILE_SIZE
  const maxAllowedMb = isChatUpload ? 8 : 20

  const contentLength = request.headers.get("Content-Length")
  if (contentLength && parseInt(contentLength, 10) > maxAllowedSize) {
    return json({ error: `File too large (max ${maxAllowedMb}MB)` }, 413, cors)
  }

  const blob = await request.blob()
  if (blob.size > maxAllowedSize) {
    return json({ error: `File too large (max ${maxAllowedMb}MB)` }, 413, cors)
  }
  const signatureBytes = new Uint8Array(await blob.arrayBuffer())
  if (!validateAttachmentSignature(signatureBytes, contentType)) {
    return json({ error: "The file contents do not match the declared media type" }, 415, cors)
  }

  const rawFilename = request.headers.get("x-filename")
  let decodedFilename = rawFilename ?? ""
  let newlyCreatedObjectKey: string | null = null
  try {
    decodedFilename = decodeURIComponent(decodedFilename)
  } catch {}
  const filename = sanitizeFilename(decodedFilename)

  let draftId = ""
  if (uploadType === "draft-image") {
    draftId = request.headers.get("x-draft-id") ?? ""
    if (!draftId) return json({ error: "Missing x-draft-id header for draft-image upload" }, 400, cors)

    const draft = await env.DB.prepare(
      "SELECT id FROM drafts WHERE id = ? AND user_id = ?",
    ).bind(draftId, ownerId).first<{ id: string }>()
    if (!draft) return json({ error: "Draft not found" }, 404, cors)
  }

  try {
    // Idempotent: reuse an existing row for the same (owner, type, draft, clientKey)
    // so client retries overwrite the same object instead of orphaning new ones.
    const existing = await env.DB.prepare(
      "SELECT id, r2_key FROM uploads WHERE user_id = ? AND type = ? AND (draft_id = ? OR (draft_id IS NULL AND ? IS NULL)) AND client_key = ?"
    ).bind(ownerId, uploadType, draftId || null, draftId || null, clientKey).first<UploadRow>()

    let serverKey: string
    let storageKey: string
    if (existing) {
      serverKey = existing.id
      storageKey = existing.r2_key
    } else {
      serverKey = crypto.randomUUID()
      storageKey = uploadType === "chat-image" || uploadType === "chat-attachment"
        ? `chat-images/${ownerId}/${serverKey}`
        : `drafts/${ownerId}/${draftId}/images/${serverKey}`
    }

    const httpMetadata: R2HTTPMetadata = {
      contentType,
      contentDisposition: `inline; filename="${filename}"`,
    }

    await env.DATA_BUCKET.put(storageKey, blob, { httpMetadata })
    if (!existing) newlyCreatedObjectKey = storageKey

    if (!existing) {
      const insert = await env.DB.prepare(
        "INSERT OR IGNORE INTO uploads (id, user_id, draft_id, type, client_key, r2_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        serverKey,
        ownerId,
        uploadType === "draft-image" ? draftId : null,
        uploadType,
        clientKey,
        storageKey,
        Date.now(),
      ).run()

      if (insert.meta.changes !== 1) {
        // Lost a race with a concurrent upload for the same client key: the
        // winner's row is canonical (unique indexes on user_id/type/draft_id/
        // client_key). Remove our just-written object and overwrite the
        // winner's object so the latest content wins and future retries
        // converge on the same key.
        await env.DATA_BUCKET.delete(storageKey).catch(() => undefined)
        newlyCreatedObjectKey = null
        const winner = await env.DB.prepare(
          "SELECT id, r2_key FROM uploads WHERE user_id = ? AND type = ? AND (draft_id = ? OR (draft_id IS NULL AND ? IS NULL)) AND client_key = ?"
        ).bind(ownerId, uploadType, draftId || null, draftId || null, clientKey).first<UploadRow>()
        if (!winner) {
          logger.error("Upload row insert ignored but no matching row found", { serverKey, ownerId, uploadType })
          return json({ error: "Internal server error" }, 500, cors)
        }
        serverKey = winner.id
        storageKey = winner.r2_key
        await env.DATA_BUCKET.put(storageKey, blob, { httpMetadata })
      }
    }

    // The row is the authoritative reachability record for a freshly minted
    // object. Once it exists, a later response error must not delete the
    // upload; before that, cleanup in the catch block prevents an R2 leak.
    newlyCreatedObjectKey = null

    return json({ success: true, url: `/api/uploads/${serverKey}`, contentType, size: blob.size, key: serverKey }, 200, cors)
  } catch (err) {
    if (newlyCreatedObjectKey) {
      await env.DATA_BUCKET.delete(newlyCreatedObjectKey).catch(() => undefined)
    }
    logger.error("Failed to upload file", { error: err, clientKey, uploadType })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = getLogger(context)
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const key = params.key as string
  if (!key) return json({ error: "Missing upload key" }, 400, cors)

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 600, 60, "uploads")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  try {
    const row = await env.DB.prepare(
      "SELECT id, user_id, r2_key FROM uploads WHERE id = ?"
    ).bind(key).first<UploadRow>()
    if (!row) return json({ error: "File not found" }, 404, cors)

    // Authenticated callers may only read their own uploads. Anonymous access
    // relies on the unguessable server-generated key (capability URL).
    const sessionUser = await getSessionUser(request, env).catch(() => null)
    if (sessionUser && sessionUser.user.id !== row.user_id) {
      return json({ error: "Forbidden" }, 403, cors)
    }

    const obj = await env.DATA_BUCKET.get(row.r2_key)
    if (!obj) return json({ error: "File not found" }, 404, cors)

    const headers = new Headers({
      // Do not reflect arbitrary R2 metadata into a browser-executable MIME
      // type. Existing rows created before the SVG restriction are served as
      // downloads until they are replaced with a safe raster upload.
      "Content-Type": safeContentType(obj.httpMetadata?.contentType),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      ...cors,
    })

    const disposition = obj.httpMetadata?.contentDisposition
    const filename = sanitizeFilename(
      disposition ? (disposition.split("filename=")[1]?.replace(/"/g, "") ?? null) : null,
    )

    try {
      headers.set("x-filename", filename)
    } catch {
      headers.set("x-filename", encodeURIComponent(filename))
    }
    if (safeContentType(obj.httpMetadata?.contentType) === "application/octet-stream") {
      headers.set("Content-Disposition", `attachment; filename="${filename}"`)
    }

    return new Response(obj.body, { headers })
  } catch (err) {
    logger.error("Failed to get upload", { error: err, key })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
