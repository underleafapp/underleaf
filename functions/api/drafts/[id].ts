import { getContextSessionUser, type User } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/response"
import { deleteDraftResource, draftVersionKey, r2Key } from "../utils/drafts"
import { isRateLimitedWithBinding } from "../utils/rate-limit"
import { readJsonBody, serializedSize, MAX_DRAFT_BODY, MAX_DOC_NODES, MAX_NODE_DATA, MAX_TITLE } from "../utils/limits"
import { UNDERLEAF_DOCUMENT_SCHEMA as documentSchema } from "@underleaf/document-core/schema"
import type { Logger } from "../utils/logger"
import type { DraftApiEnv } from "../types/environment"
import { getLogger } from "../types/context"
import { decodePathSegment } from "../utils/request"

type Env = DraftApiEnv

interface SaveReceipt {
  request_hash: string
  version: number
}

type SessionUser = { user: User }

function apiError(
  cors: Record<string, string>,
  status: number,
  code: string,
  error: string,
  extra: Record<string, unknown> = {},
): Response {
  return json({ error, code, ...extra }, status, cors)
}

function validMutationId(value: unknown): value is string {
  return typeof value === "string" && value.length >= 8 && value.length <= 128
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalStringify).join(",")}]`
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  const entries = keys.map((key) => `${JSON.stringify(key)}:${canonicalStringify(record[key])}`)
  return `{${entries.join(",")}}`
}

async function requestHash(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalStringify(value))
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

async function replayReceipt(
  db: D1Database,
  userId: string,
  draftId: string,
  mutationId: string,
  hash: string,
  cors: Record<string, string>,
): Promise<Response | null> {
  const receipt = await db.prepare(
    "SELECT request_hash, version FROM draft_save_receipts WHERE user_id = ? AND draft_id = ? AND mutation_id = ?",
  ).bind(userId, draftId, mutationId).first<SaveReceipt>()
  if (!receipt) return null
  if (receipt.request_hash !== hash) {
    return apiError(cors, 409, "IDEMPOTENCY_KEY_REUSE", "A save operation id cannot be reused for different content.")
  }
  return json({ success: true, version: receipt.version, replayed: true }, 200, cors)
}

async function storeReceipt(
  db: D1Database,
  userId: string,
  draftId: string,
  mutationId: string,
  hash: string,
  version: number,
): Promise<void> {
  await db.prepare(
    "INSERT OR IGNORE INTO draft_save_receipts (user_id, draft_id, mutation_id, request_hash, version, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(userId, draftId, mutationId, hash, version, Date.now()).run()
}

async function deleteUnreferencedObject(db: D1Database, bucket: R2Bucket, objectKey: string, logger: Logger, draftId: string): Promise<void> {
  try {
    // Concurrent requests derive distinct keys when their bodies differ. Never
    // delete an object if a competing request has already made it the live version.
    const reference = await db.prepare("SELECT id FROM drafts WHERE id = ? AND object_key = ?")
      .bind(draftId, objectKey)
      .first<{ id: string }>()
    if (reference) return
    await bucket.delete(objectKey)
  } catch (error) {
    logger.warn("Failed to clean up unreferenced draft version", { draftId, objectKey, error })
  }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export async function handleDraftGet(
  request: Request,
  env: Env,
  rawDraftId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const rateKey = userId || request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited } = await isRateLimitedWithBinding(env.DB, rateKey, 120, 60, "drafts", env.RATE_LIMITER_DRAFTS)
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  if (!rawDraftId) return json({ error: "Missing draft id" }, 400, cors)
  const draftId = decodePathSegment(rawDraftId)
  if (!draftId) return json({ error: "Invalid draft id" }, 400, cors)

  try {
    const draftRow = await env.DB.prepare(
      "SELECT version, user_id, document_version, object_key, starred_at, trashed_at FROM drafts WHERE id = ?"
    ).bind(draftId).first<{ version: number; user_id: string; document_version: number; object_key: string | null; starred_at?: number | null; trashed_at?: number | null }>()

    if (draftRow && draftRow.document_version !== 2) {
      return json({ error: "unsupported legacy format", code: "UNSUPPORTED_LEGACY_FORMAT" }, 415, cors)
    }

    const ownerId: string | null = draftRow?.user_id ?? null
    let version = draftRow?.version ?? 1

    if (!ownerId) return json({ error: "Draft not found" }, 404, cors)

    // Ownership gate: the row may exist under another user's namespace (or be
    // re-indexed for them) — never serve a draft the caller does not own.
    if (ownerId !== userId) {
      return json({ error: "Draft not found" }, 404, cors)
    }

    const obj = await env.DATA_BUCKET.get(draftRow?.object_key || r2Key(ownerId, draftId))
    if (!obj) return json({ error: "Draft not found" }, 404, cors)

    const data = await obj.json() as unknown
    const validation = documentSchema.safeParse(data)
    if (!validation.success) {
      return json({ error: "unsupported legacy format", code: "UNSUPPORTED_LEGACY_FORMAT" }, 415, cors)
    }
    const response = json({
      ...validation.data,
      _version: version,
      starred: Boolean(draftRow?.starred_at),
      trashed: Boolean(draftRow?.trashed_at),
      starredAt: draftRow?.starred_at ?? null,
      trashedAt: draftRow?.trashed_at ?? null,
    }, 200, cors)
    response.headers.set("ETag", `\"draft-${version}\"`)
    return response
  } catch (err) {
    logger.error("Failed to get draft", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export async function handleDraftPut(
  request: Request,
  env: Env,
  rawDraftId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const rateKey = userId || request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited } = await isRateLimitedWithBinding(env.DB, rateKey, 120, 60, "drafts", env.RATE_LIMITER_DRAFTS)
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  if (!rawDraftId) return json({ error: "Missing draft id" }, 400, cors)
  const draftId = decodePathSegment(rawDraftId)
  if (!draftId) return json({ error: "Invalid draft id" }, 400, cors)

  let uncommittedObjectKey: string | null = null

  try {
    const parsed = await readJsonBody<Record<string, unknown>>(request, MAX_DRAFT_BODY, cors)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const mutationId = body.mutationId
    if (!validMutationId(mutationId)) {
      return apiError(cors, 400, "INVALID_MUTATION_ID", "A valid mutationId is required for document saves.")
    }
    const hash = await requestHash(body)
    const replay = await replayReceipt(env.DB, userId, draftId, mutationId, hash, cors)
    if (replay) return replay

    const validation = documentSchema.safeParse(body)
    if (!validation.success || validation.data.id !== draftId) {
      return apiError(cors, 400, "DOCUMENT_VALIDATION_FAILED", "Invalid V2 document content")
    }
    const document = validation.data
    if (document.content.length > MAX_DOC_NODES) {
      return apiError(cors, 400, "DOCUMENT_LIMIT_EXCEEDED", `Content array exceeds ${MAX_DOC_NODES} item limit`)
    }
    for (const node of document.content) {
      if (serializedSize(node) > MAX_NODE_DATA) {
        return apiError(cors, 400, "DOCUMENT_LIMIT_EXCEEDED", `Content node ${(node as { id: string }).id} exceeds ${(MAX_NODE_DATA / 1024).toFixed(0)} KB limit`)
      }
    }
    if (document.title.length > MAX_TITLE) {
      return apiError(cors, 400, "DOCUMENT_LIMIT_EXCEEDED", `Title exceeds ${MAX_TITLE} character limit`)
    }

    const indexed = await env.DB.prepare(
      "SELECT user_id, document_version, version, trashed_at FROM drafts WHERE id = ?"
    ).bind(draftId).first<{ user_id: string; document_version: number; version: number; trashed_at?: number | null }>()
    if (indexed && indexed.trashed_at) {
      return apiError(cors, 400, "DRAFT_TRASHED", "Cannot save to a trashed draft.")
    }
    if (indexed && indexed.document_version !== 2) {
      return json({ error: "unsupported legacy format", code: "UNSUPPORTED_LEGACY_FORMAT" }, 415, cors)
    }
    const ownerId = indexed?.user_id ?? userId
    if (ownerId !== userId) return json({ error: "Draft not found" }, 404, cors)

    const now = Date.now()

    const clientVersion = typeof body.clientVersion === "number" ? body.clientVersion : null
    if (indexed && clientVersion !== indexed.version) {
      return apiError(cors, 409, "VERSION_CONFLICT", "Version conflict", {
        currentVersion: indexed.version,
        message: "This draft has been modified by someone else. Refresh to see the latest changes.",
      })
    }

    // Include the canonical request hash so concurrent reuses of one mutation
    // id cannot overwrite each other's R2 object. Identical retries still map
    // to the same key and are replayed through the receipt table.
    const objectKey = draftVersionKey(ownerId, draftId, `${mutationId}-${hash}`)
    await env.DATA_BUCKET.put(objectKey, JSON.stringify(document), {
      httpMetadata: { contentType: "application/json" },
    })
    uncommittedObjectKey = objectKey

    // A first save must be a strict INSERT. If two tabs race to create the
    // same draft id, only one can win; the loser cleans up its immutable R2
    // object and receives a conflict instead of overwriting version 1.
    const updated = indexed
      ? await env.DB.prepare(
        `UPDATE drafts SET
           title = ?, updated_at = ?, node_count = ?,
           document_version = 2, object_key = ?, version = version + 1
         WHERE id = ? AND user_id = ? AND document_version = 2 AND version = ?
         RETURNING version`,
      ).bind(
        document.title,
        now,
        document.content.length,
        objectKey,
        draftId,
        ownerId,
        indexed.version,
      ).first<{ version: number }>()
      : await env.DB.prepare(
        `INSERT INTO drafts
         (id, user_id, title, updated_at, created_at, version, node_count, document_version, object_key)
         VALUES (?, ?, ?, ?, ?, 1, ?, 2, ?)
         ON CONFLICT (id) DO NOTHING
         RETURNING version`,
      ).bind(
        draftId,
        ownerId,
        document.title,
        now,
        now,
        document.content.length,
        objectKey,
      ).first<{ version: number }>()

    if (!updated) {
      await deleteUnreferencedObject(env.DB, env.DATA_BUCKET, objectKey, logger, draftId)
      uncommittedObjectKey = null
      const racedReplay = await replayReceipt(env.DB, userId, draftId, mutationId, hash, cors)
      if (racedReplay) return racedReplay
      return apiError(cors, 409, "VERSION_CONFLICT", "Version conflict")
    }

    // The durable pointer now references this immutable object. Receipt
    // persistence is useful for retries but must not make a committed save
    // look uncommitted if it happens to fail afterwards.
    uncommittedObjectKey = null

    try {
      await storeReceipt(env.DB, userId, draftId, mutationId, hash, updated.version)
    } catch (error) {
      logger.error("Draft saved but idempotency receipt could not be stored", { draftId, mutationId, error })
    }

    logger.info("Draft saved", { draftId, mutationId, version: updated.version, mode: "put" })
    return json({ success: true, version: updated.version, replayed: false }, 200, cors)
  } catch (err) {
    if (uncommittedObjectKey) {
      await deleteUnreferencedObject(env.DB, env.DATA_BUCKET, uncommittedObjectKey, logger, draftId)
    }
    logger.error("Failed to save draft", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export async function handleDraftDelete(
  request: Request,
  env: Env,
  rawDraftId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const rateKey = userId || request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited } = await isRateLimitedWithBinding(env.DB, rateKey, 60, 60, "drafts", env.RATE_LIMITER_DRAFTS)
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  if (!rawDraftId) return json({ error: "Missing draft id" }, 400, cors)
  const draftId = decodePathSegment(rawDraftId)
  if (!draftId) return json({ error: "Invalid draft id" }, 400, cors)

  try {
    const status = await deleteDraftResource(env.DB, env.DATA_BUCKET, draftId, userId, userId)
    if (status === "not-found") return json({ error: "Draft not found" }, 404, cors)
    if (status === "forbidden") return json({ error: "Only the draft owner can delete" }, 403, cors)
    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete draft", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

/** Pages compatibility adapters for direct endpoint tests and local tooling. */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const sessionUser = await getContextSessionUser(context).catch(() => null)
  return handleDraftGet(context.request, context.env, context.params.id as string | undefined, sessionUser, getLogger(context))
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const sessionUser = await getContextSessionUser(context).catch(() => null)
  return handleDraftPut(context.request, context.env, context.params.id as string | undefined, sessionUser, getLogger(context))
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const sessionUser = await getContextSessionUser(context).catch(() => null)
  return handleDraftDelete(context.request, context.env, context.params.id as string | undefined, sessionUser, getLogger(context))
}
