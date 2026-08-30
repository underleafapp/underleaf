import { getContextSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { deleteDraftResource, draftVersionKey, r2Key } from "../utils/drafts"
import { isRateLimitedWithBinding } from "../utils/rate-limit"
import { readJsonBody, serializedSize, MAX_DRAFT_BODY, MAX_DOC_NODES, MAX_NODE_DATA, MAX_TITLE } from "../utils/limits"
import type { Logger } from "../utils/logger"
import { validateDocument } from "../utils/document-validation"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  DATA_BUCKET: R2Bucket
  RATE_LIMITER_DRAFTS?: import("../utils/rate-limit").CloudflareRateLimiter
}

type PatchNode = { id: string; node: unknown } | { id: string; delete: true }
interface PatchBody {
  baseVersion: number
  mutationId: string
  changedNodes?: PatchNode[]
  order?: string[]
  metadata?: {
    title?: string
    folderId?: string | null
    publishing?: Record<string, unknown>
    variables?: Array<{ key: string; value: string }>
  }
  updatedAt: string
}

interface SaveReceipt {
  request_hash: string
  version: number
}

function apiError(
  cors: HeadersInit,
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

async function requestHash(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

async function replayReceipt(
  db: D1Database,
  userId: string,
  draftId: string,
  mutationId: string,
  hash: string,
  cors: HeadersInit,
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
    // Concurrent retries use the deterministic mutation object key. Never
    // delete it if a competing request has already made it the live version.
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

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimitedWithBinding(env.DB, ip, 120, 60, "drafts", env.RATE_LIMITER_DRAFTS)
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  try {
    const draftRow = await env.DB.prepare(
      "SELECT version, user_id, folder_id, document_version, object_key FROM drafts WHERE id = ?"
    ).bind(draftId).first<{ version: number; user_id: string; folder_id: string | null; document_version: number; object_key: string | null }>()

    if (draftRow && draftRow.document_version !== 2) {
      return json({ error: "unsupported legacy format", code: "UNSUPPORTED_LEGACY_FORMAT" }, 415, cors)
    }

    const ownerId: string | null = draftRow?.user_id ?? null
    let version = draftRow?.version ?? 1
    let folderId = draftRow?.folder_id ?? null

    if (!ownerId) return json({ error: "Draft not found" }, 404, cors)

    // Ownership gate: the row may exist under another user's namespace (or be
    // re-indexed for them) — never serve a draft the caller does not own.
    if (ownerId !== userId) {
      return json({ error: "Draft not found" }, 404, cors)
    }

    const obj = await env.DATA_BUCKET.get(draftRow?.object_key || r2Key(ownerId, draftId))
    if (!obj) return json({ error: "Draft not found" }, 404, cors)

    const data = await obj.json() as unknown
    const validation = validateDocument(data)
    if (!validation.success) {
      return json({ error: "unsupported legacy format", code: "UNSUPPORTED_LEGACY_FORMAT" }, 415, cors)
    }
    const response = json({ ...validation.data, _version: version, folderId }, 200, cors)
    response.headers.set("ETag", `\"draft-${version}\"`)
    return response
  } catch (err) {
    logger.error("Failed to get draft", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimitedWithBinding(env.DB, ip, 30, 60, "drafts", env.RATE_LIMITER_DRAFTS)
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  try {
    const parsed = await readJsonBody<Record<string, unknown>>(request, MAX_DRAFT_BODY)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const mutationId = body.mutationId
    if (!validMutationId(mutationId)) {
      return apiError(cors, 400, "INVALID_MUTATION_ID", "A valid mutationId is required for document saves.")
    }
    const hash = await requestHash(body)
    const replay = await replayReceipt(env.DB, userId, draftId, mutationId, hash, cors)
    if (replay) return replay

    const validation = validateDocument(body)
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

    const indexed = await env.DB.prepare("SELECT user_id, document_version, version FROM drafts WHERE id = ?").bind(draftId).first<{ user_id: string; document_version: number; version: number }>()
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

    const objectKey = draftVersionKey(ownerId, draftId, mutationId)
    await env.DATA_BUCKET.put(objectKey, JSON.stringify(document), {
      httpMetadata: { contentType: "application/json" },
    })

    const targetFolderId = document.folderId ?? null

    const updated = await env.DB.prepare(
      `INSERT INTO drafts (id, user_id, title, updated_at, created_at, version, folder_id, node_count, document_version, object_key)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, 2, ?)
       ON CONFLICT (id) DO UPDATE SET
         title = excluded.title,
         updated_at = excluded.updated_at,
         folder_id = excluded.folder_id,
         node_count = excluded.node_count,
         document_version = 2,
         object_key = excluded.object_key,
         version = drafts.version + 1
       WHERE drafts.user_id = excluded.user_id
         AND drafts.version = ?
       RETURNING version`
      ).bind(
        draftId,
        ownerId,
        document.title,
        now,
        now,
        targetFolderId,
        document.content.length,
        objectKey,
        indexed?.version ?? 1,
      ).first<{ version: number }>()

    if (!updated) {
      await deleteUnreferencedObject(env.DB, env.DATA_BUCKET, objectKey, logger, draftId)
      const racedReplay = await replayReceipt(env.DB, userId, draftId, mutationId, hash, cors)
      if (racedReplay) return racedReplay
      return apiError(cors, 409, "VERSION_CONFLICT", "Version conflict")
    }

    try {
      await storeReceipt(env.DB, userId, draftId, mutationId, hash, updated.version)
    } catch (error) {
      logger.error("Draft saved but idempotency receipt could not be stored", { draftId, mutationId, error })
    }

    logger.info("Draft saved", { draftId, mutationId, version: updated.version, mode: "put" })
    return json({ success: true, version: updated.version, replayed: false }, 200, cors)
  } catch (err) {
    logger.error("Failed to save draft", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimitedWithBinding(env.DB, ip, 30, 60, "drafts", env.RATE_LIMITER_DRAFTS)
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  const userId = sessionUser?.user.id ?? ""
  const draftId = params.id as string
  if (!userId) return json({ error: "Authentication required" }, 401, cors)
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  try {
    const parsed = await readJsonBody<PatchBody>(request, MAX_DRAFT_BODY)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    if (!Number.isInteger(body.baseVersion) || body.baseVersion < 1 || typeof body.updatedAt !== "string" || !validMutationId(body.mutationId)) {
      return apiError(cors, 400, "PATCH_INVARIANT_FAILED", "Invalid document patch")
    }
    const hash = await requestHash(body)
    const replay = await replayReceipt(env.DB, userId, draftId, body.mutationId, hash, cors)
    if (replay) return replay

    const row = await env.DB.prepare(
      "SELECT version, user_id, document_version, object_key FROM drafts WHERE id = ?",
    ).bind(draftId).first<{ version: number; user_id: string; document_version: number; object_key: string | null }>()
    if (row && row.document_version !== 2) {
      return json({ error: "unsupported legacy format", code: "UNSUPPORTED_LEGACY_FORMAT" }, 415, cors)
    }
    const ownerId = row?.user_id ?? userId
    if (ownerId !== userId) return json({ error: "Draft not found" }, 404, cors)
    const currentVersion = row?.version ?? 1
    if (currentVersion !== body.baseVersion) {
      return apiError(cors, 409, "VERSION_CONFLICT", "Version conflict", {
        currentVersion,
        message: "This draft has been modified by someone else. Refresh to see the latest changes.",
      })
    }

    const object = await env.DATA_BUCKET.get(row?.object_key || r2Key(ownerId, draftId))
    if (!object) return json({ error: "Draft not found" }, 404, cors)
    const currentValidation = validateDocument(await object.json())
    if (!currentValidation.success) return apiError(cors, 400, "DOCUMENT_VALIDATION_FAILED", "Invalid V2 document content")
    const current = currentValidation.data
    const nodes = new Map(current.content.map((node) => [node.id, node]))
    const touchedIds = new Set<string>()
    for (const change of body.changedNodes ?? []) {
      if (!change || typeof change.id !== "string" || !change.id || touchedIds.has(change.id)) {
        return apiError(cors, 400, "PATCH_INVARIANT_FAILED", "Invalid changed node")
      }
      touchedIds.add(change.id)
      if ("delete" in change && change.delete === true) nodes.delete(change.id)
      else if ("node" in change && change.node && typeof change.node === "object" && (change.node as { id?: unknown }).id === change.id) {
        nodes.set(change.id, change.node as typeof current.content[number])
      } else return apiError(cors, 400, "PATCH_INVARIANT_FAILED", "Changed node id mismatch")
    }

    let content = current.content.map((node) => nodes.get(node.id)!).filter(Boolean)
    if (body.order !== undefined) {
      if (!Array.isArray(body.order) || body.order.some((id) => typeof id !== "string") || new Set(body.order).size !== body.order.length || body.order.length !== nodes.size || body.order.some((id) => !nodes.has(id))) {
        return apiError(cors, 400, "PATCH_INVARIANT_FAILED", "Document order does not match changed content")
      }
      content = body.order.map((id) => nodes.get(id)!)
    }
    const metadata = body.metadata ?? {}
    const candidate = {
      ...current,
      content,
      ...(metadata.title !== undefined ? { title: metadata.title } : {}),
      ...(metadata.folderId !== undefined ? { folderId: metadata.folderId } : {}),
      ...(metadata.publishing !== undefined ? { publishing: metadata.publishing } : {}),
      ...(metadata.variables !== undefined ? { variables: metadata.variables } : {}),
      updatedAt: body.updatedAt,
    }
    const validation = validateDocument(candidate)
    if (!validation.success) return apiError(cors, 400, "DOCUMENT_VALIDATION_FAILED", "Invalid V2 document content")
    if (validation.data.content.length > MAX_DOC_NODES || validation.data.title.length > MAX_TITLE || validation.data.content.some((node) => serializedSize(node) > MAX_NODE_DATA)) {
      return apiError(cors, 400, "DOCUMENT_LIMIT_EXCEEDED", "Document exceeds the configured limits")
    }

    const objectKey = draftVersionKey(ownerId, draftId, body.mutationId)
    await env.DATA_BUCKET.put(objectKey, JSON.stringify(validation.data), { httpMetadata: { contentType: "application/json" } })
    const updated = await env.DB.prepare(
      "UPDATE drafts SET title = ?, updated_at = ?, folder_id = ?, node_count = ?, object_key = ?, version = version + 1, document_version = 2 WHERE id = ? AND user_id = ? AND version = ? RETURNING version",
    ).bind(validation.data.title, Date.now(), validation.data.folderId ?? null, validation.data.content.length, objectKey, draftId, ownerId, body.baseVersion).first<{ version: number }>()
    if (!updated) {
      await deleteUnreferencedObject(env.DB, env.DATA_BUCKET, objectKey, logger, draftId)
      const racedReplay = await replayReceipt(env.DB, userId, draftId, body.mutationId, hash, cors)
      if (racedReplay) return racedReplay
      return apiError(cors, 409, "VERSION_CONFLICT", "Version conflict", { currentVersion: body.baseVersion + 1 })
    }
    try {
      await storeReceipt(env.DB, userId, draftId, body.mutationId, hash, updated.version)
    } catch (error) {
      logger.error("Draft patch saved but idempotency receipt could not be stored", { draftId, mutationId: body.mutationId, error })
    }
    logger.info("Draft saved", { draftId, mutationId: body.mutationId, version: updated.version, mode: "patch", changedNodeCount: body.changedNodes?.length ?? 0 })
    return json({ success: true, version: updated.version, replayed: false }, 200, cors)
  } catch (err) {
    logger.error("Failed to patch draft", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimitedWithBinding(env.DB, ip, 30, 60, "drafts", env.RATE_LIMITER_DRAFTS)
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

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
