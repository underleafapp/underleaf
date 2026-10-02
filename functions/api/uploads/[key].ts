import { getSessionUser, type User } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/response"
import { isRateLimited } from "../utils/rate-limit"
import { withCompensatingR2Write } from "../utils/r2-compensation"
import type { ApiEnv, ObjectStorageEnv } from "../types/environment"
import { getLogger } from "../types/context"
import type { Logger } from "../utils/logger"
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

type SessionUser = { user: User }

export async function handleUploadPut(
  request: Request,
  env: Env,
  clientKey: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const ownerId = sessionUser.user.id

  const rateKey = ownerId || request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited } = await isRateLimited(env.DB, rateKey, 60, 60, "uploads")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  if (!clientKey) return json({ error: "Missing upload key" }, 400, cors)
  if (!CLIENT_KEY_RE.test(clientKey)) return json({ error: "Invalid upload key" }, 400, cors)

  const uploadType = request.headers.get("x-upload-type") ?? ""
  const uploadTypeFailure = validateUploadType(uploadType)
  if (uploadTypeFailure || !isValidUploadType(uploadType)) {
    return json({ error: uploadTypeFailure?.message ?? "Invalid upload type" }, uploadTypeFailure?.status ?? 400, cors)
  }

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
  try { decodedFilename = decodeURIComponent(decodedFilename) } catch {}
  const filename = sanitizeFilename(decodedFilename)

  let draftId = ""
  if (uploadType === "draft-image") {
    draftId = request.headers.get("x-draft-id") ?? ""
    if (!draftId) return json({ error: "Missing x-draft-id header for draft-image upload" }, 400, cors)
    if (!await findOwnedDraft(env.DB, draftId, ownerId)) return json({ error: "Draft not found" }, 404, cors)
  }

  try {
    return await withCompensatingR2Write(env.DATA_BUCKET, async (writes) => {
      const targetInput = { ownerId, uploadType, draftId, clientKey }
      const existing = await findUploadTarget(env.DB, targetInput)
      const target = createUploadTarget(targetInput, existing)
      let serverKey = target.serverKey
      let storageKey = target.storageKey
      const httpMetadata = buildUploadMetadata(contentType, filename)
      const matchesStoredBytes = async (key: string): Promise<boolean> => {
        const stored = await env.DATA_BUCKET.get(key)
        if (!stored || normalizeContentType(stored.httpMetadata?.contentType ?? "") !== contentType) return false
        const bytes = new Uint8Array(await stored.arrayBuffer())
        return bytes.length === signatureBytes.length && bytes.every((byte, index) => byte === signatureBytes[index])
      }
      if (existing) {
        if (!await matchesStoredBytes(storageKey)) return json({ error: "Upload keys cannot replace existing content", code: "UPLOAD_KEY_REUSE" }, 409, cors)
        return json({ success: true, url: `/api/uploads/${serverKey}`, contentType, size: blob.size, key: serverKey }, 200, cors)
      }

      await env.DATA_BUCKET.put(storageKey, blob, { httpMetadata })
      if (!existing) writes.track(storageKey)

      if (!existing) {
        const insert = await insertUploadRecord(env.DB, targetInput, target)
        if (insert.meta.changes !== 1) {
          await writes.rollback()
          const winner = await findUploadTarget(env.DB, targetInput)
          if (!winner) {
            logger.error("Upload row insert ignored but no matching row found", { serverKey, ownerId, uploadType })
            return json({ error: "Internal server error" }, 500, cors)
          }
          serverKey = winner.id
          storageKey = winner.r2_key
          if (!await matchesStoredBytes(storageKey)) return json({ error: "Upload keys cannot replace existing content", code: "UPLOAD_KEY_REUSE" }, 409, cors)
        } else {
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

export async function handleUploadGet(
  request: Request,
  env: Env,
  key: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  if (!key) return json({ error: "Missing upload key" }, 400, cors)

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 600, 60, "uploads")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  try {
    const row = await env.DB.prepare("SELECT id, user_id, r2_key FROM uploads WHERE id = ?")
      .bind(key).first<{ id: string; user_id: string; r2_key: string }>()
    if (!row) return json({ error: "File not found" }, 404, cors)
    if (sessionUser && sessionUser.user.id !== row.user_id) return json({ error: "Forbidden" }, 403, cors)

    const obj = await env.DATA_BUCKET.get(row.r2_key)
    if (!obj) return json({ error: "File not found" }, 404, cors)

    const contentType = safeReadContentType(obj.httpMetadata?.contentType)
    const headers = new Headers({
      "Content-Type": contentType,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      ...cors,
    })
    const disposition = obj.httpMetadata?.contentDisposition
    const filename = sanitizeFilename(disposition ? (disposition.split("filename=")[1]?.replace(/"/g, "") ?? null) : null)
    try { headers.set("x-filename", filename) } catch { headers.set("x-filename", encodeURIComponent(filename)) }
    if (contentType === "application/octet-stream") headers.set("Content-Disposition", `attachment; filename="${filename}"`)
    return new Response(obj.body, { headers })
  } catch (err) {
    logger.error("Failed to get upload", { error: err, key })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleUploadPut(
    context.request,
    context.env,
    context.params.key as string | undefined,
    sessionUser,
    getLogger(context),
  )
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleUploadGet(
    context.request,
    context.env,
    context.params.key as string | undefined,
    sessionUser,
    getLogger(context),
  )
}
