import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/response"
import { isRateLimited } from "../utils/rate-limit"
import { withCompensatingR2Write } from "../utils/r2-compensation"
import type { ApiEnv, ObjectStorageEnv } from "../types/environment"
import { getLogger } from "../types/context"
import {
  CLIENT_KEY_RE,
  UPLOAD_TYPES,
  buildUploadMetadata,
  createUploadTarget,
  findOwnedDraft,
  findUploadTarget,
  insertUploadRecord,
  isValidUploadType,
  normalizeContentType,
  safeReadContentType,
  sanitizeFilename,
  validateDeclaredContentType,
  validateUploadSignature,
  validateUploadSize,
  validateUploadType,
  type UploadType,
} from "./service"

type Env = ApiEnv & ObjectStorageEnv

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
  const uploadTypeFailure = validateUploadType(uploadType)
  if (uploadTypeFailure || !isValidUploadType(uploadType)) return json({ error: uploadTypeFailure?.message ?? "Invalid upload type" }, uploadTypeFailure?.status ?? 400, cors)

  const requestedContentType = request.headers.get("Content-Type") ?? "application/octet-stream"
  const contentType = normalizeContentType(requestedContentType)
  const contentTypeFailure = validateDeclaredContentType(uploadType, contentType)
  if (contentTypeFailure) return json({ error: contentTypeFailure.message }, contentTypeFailure.status, cors)

  const contentLength = request.headers.get("Content-Length")
  const blob = await request.blob()
  const sizeFailure = validateUploadSize(uploadType, contentLength, blob.size)
  if (sizeFailure) return json({ error: sizeFailure.message }, sizeFailure.status, cors)
  const signatureBytes = new Uint8Array(await blob.arrayBuffer())
  const signatureFailure = validateUploadSignature(signatureBytes, contentType)
  if (signatureFailure) return json({ error: signatureFailure.message }, signatureFailure.status, cors)

  const rawFilename = request.headers.get("x-filename")
  let decodedFilename = rawFilename ?? ""
  try {
    decodedFilename = decodeURIComponent(decodedFilename)
  } catch {}
  const filename = sanitizeFilename(decodedFilename)

  let draftId = ""
  if (uploadType === "draft-image") {
    draftId = request.headers.get("x-draft-id") ?? ""
    if (!draftId) return json({ error: "Missing x-draft-id header for draft-image upload" }, 400, cors)

    if (!await findOwnedDraft(env.DB, draftId, ownerId)) return json({ error: "Draft not found" }, 404, cors)
  }

  try {
    return await withCompensatingR2Write(env.DATA_BUCKET, async (writes) => {
    // Idempotent: reuse an existing row for the same (owner, type, draft, clientKey)
    // so client retries overwrite the same object instead of orphaning new ones.
    const targetInput = { ownerId, uploadType, draftId, clientKey }
    const existing = await findUploadTarget(env.DB, targetInput)
    const target = createUploadTarget(targetInput, existing)
    let serverKey = target.serverKey
    let storageKey = target.storageKey
    const httpMetadata = buildUploadMetadata(contentType, filename)

    await env.DATA_BUCKET.put(storageKey, blob, { httpMetadata })
    if (!existing) writes.track(storageKey)

    if (!existing) {
      const insert = await insertUploadRecord(env.DB, targetInput, target)

      if (insert.meta.changes !== 1) {
        // Lost a race with a concurrent upload for the same client key: the
        // winner's row is canonical (unique indexes on user_id/type/draft_id/
        // client_key). Remove our just-written object and overwrite the
        // winner's object so the latest content wins and future retries
        // converge on the same key.
        await writes.rollback()
        const winner = await findUploadTarget(env.DB, targetInput)
        if (!winner) {
          logger.error("Upload row insert ignored but no matching row found", { serverKey, ownerId, uploadType })
          return json({ error: "Internal server error" }, 500, cors)
        }
        serverKey = winner.id
        storageKey = winner.r2_key
        await env.DATA_BUCKET.put(storageKey, blob, { httpMetadata })
      } else {
        // The upload row is now the durable pointer; a later response failure
        // must not make this reachable object look uncommitted.
        writes.commit()
      }
    }

    return json({ success: true, url: `/api/uploads/${serverKey}`, contentType, size: blob.size, key: serverKey }, 200, cors)
    }, (objectKey, error) => logger.warn("Failed to clean up unreferenced upload", { objectKey, error }))
  } catch (err) {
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
    ).bind(key).first<{ id: string; user_id: string; r2_key: string }>()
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
      "Content-Type": safeReadContentType(obj.httpMetadata?.contentType),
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
    if (safeReadContentType(obj.httpMetadata?.contentType) === "application/octet-stream") {
      headers.set("Content-Disposition", `attachment; filename="${filename}"`)
    }

    return new Response(obj.body, { headers })
  } catch (err) {
    logger.error("Failed to get upload", { error: err, key })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
