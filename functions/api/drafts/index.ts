import { getContextSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { deleteDraftResource } from "../utils/drafts"
import { isRateLimitedWithBinding } from "../utils/rate-limit"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  DATA_BUCKET: R2Bucket
  RATE_LIMITER_DRAFTS?: import("../utils/rate-limit").CloudflareRateLimiter
}

const MAX_BATCH_DELETE = 100
const MAX_DRAFT_LIST = 100

interface DraftListRow {
  id: string
  title: string
  updated_at: number
  node_count: number
  version: number
  document_version: number
  folder_id: string | null
  starred_at: number | null
  trashed_at: number | null
}

function trashFilter(request: Request): "active" | "all" | "trash" {
  const url = new URL(request.url)
  const include = url.searchParams.get("include_trash") ?? url.searchParams.get("includeTrash")
  const only = url.searchParams.get("trash") ?? url.searchParams.get("trashed")
  if (only === "only" || only === "trash" || only === "trashed") return "trash"
  if (include === "1" || include === "true" || include === "yes" || include === "all") return "all"
  return "active"
}

function trashClause(request: Request): string {
  const filter = trashFilter(request)
  return filter === "all" ? "" : filter === "trash" ? " AND trashed_at IS NOT NULL" : " AND trashed_at IS NULL"
}

function encodeCursor(updatedAt: number, id: string): string {
  return btoa(JSON.stringify({ updatedAt, id }))
}

function decodeCursor(raw: string | null): { updatedAt: number; id: string } | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(atob(raw)) as Record<string, unknown>
    return typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt) && typeof parsed.id === "string"
      ? { updatedAt: parsed.updatedAt, id: parsed.id }
      : null
  } catch {
    return null
  }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimitedWithBinding(env.DB, ip, 60, 60, "draft-list", env.RATE_LIMITER_DRAFTS)
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  try {
    const url = new URL(request.url)
    const cursor = decodeCursor(url.searchParams.get("cursor"))
    const folderIdParam = url.searchParams.get("folder_id")
    const trashPredicate = trashClause(request)
    let rows
    if (folderIdParam === "root") {
      rows = cursor
        ? await env.DB.prepare(
          `SELECT id, title, updated_at, node_count, version, document_version, folder_id, starred_at, trashed_at FROM drafts WHERE user_id = ? AND document_version = 2 AND (folder_id IS NULL OR folder_id = '')${trashPredicate} AND (updated_at < ? OR (updated_at = ? AND id < ?)) ORDER BY updated_at DESC, id DESC LIMIT ?`
        ).bind(userId, cursor.updatedAt, cursor.updatedAt, cursor.id, MAX_DRAFT_LIST).all<DraftListRow>()
        : await env.DB.prepare(
          `SELECT id, title, updated_at, node_count, version, document_version, folder_id, starred_at, trashed_at FROM drafts WHERE user_id = ? AND document_version = 2 AND (folder_id IS NULL OR folder_id = '')${trashPredicate} ORDER BY updated_at DESC, id DESC LIMIT ?`
        ).bind(userId, MAX_DRAFT_LIST).all<DraftListRow>()
    } else if (folderIdParam) {
      rows = cursor
        ? await env.DB.prepare(
          `SELECT id, title, updated_at, node_count, version, document_version, folder_id, starred_at, trashed_at FROM drafts WHERE user_id = ? AND document_version = 2 AND folder_id = ?${trashPredicate} AND (updated_at < ? OR (updated_at = ? AND id < ?)) ORDER BY updated_at DESC, id DESC LIMIT ?`
        ).bind(userId, folderIdParam, cursor.updatedAt, cursor.updatedAt, cursor.id, MAX_DRAFT_LIST).all<DraftListRow>()
        : await env.DB.prepare(
          `SELECT id, title, updated_at, node_count, version, document_version, folder_id, starred_at, trashed_at FROM drafts WHERE user_id = ? AND document_version = 2 AND folder_id = ?${trashPredicate} ORDER BY updated_at DESC, id DESC LIMIT ?`
        ).bind(userId, folderIdParam, MAX_DRAFT_LIST).all<DraftListRow>()
    } else {
      rows = cursor
        ? await env.DB.prepare(
          `SELECT id, title, updated_at, node_count, version, document_version, folder_id, starred_at, trashed_at FROM drafts WHERE user_id = ? AND document_version = 2${trashPredicate} AND (updated_at < ? OR (updated_at = ? AND id < ?)) ORDER BY updated_at DESC, id DESC LIMIT ?`
        ).bind(userId, cursor.updatedAt, cursor.updatedAt, cursor.id, MAX_DRAFT_LIST).all<DraftListRow>()
        : await env.DB.prepare(
          `SELECT id, title, updated_at, node_count, version, document_version, folder_id, starred_at, trashed_at FROM drafts WHERE user_id = ? AND document_version = 2${trashPredicate} ORDER BY updated_at DESC, id DESC LIMIT ?`
        ).bind(userId, MAX_DRAFT_LIST).all<DraftListRow>()
    }

    const drafts = (rows.results ?? []).filter((r) => r.document_version === 2).map(r => ({
      id: r.id,
      title: r.title,
      updatedAt: r.updated_at,
      nodeCount: r.node_count,
      version: r.version ?? 1,
      folderId: r.folder_id ?? null,
      starred: Boolean(r.starred_at),
      trashed: Boolean(r.trashed_at),
      starredAt: r.starred_at ?? null,
      trashedAt: r.trashed_at ?? null,
    }))

    const last = rows.results?.[rows.results.length - 1]
    return json({
      drafts,
      nextCursor: rows.results?.length === MAX_DRAFT_LIST && last ? encodeCursor(last.updated_at, last.id) : null,
    }, 200, cors)
  } catch (err) {
    logger.error("Failed to list drafts", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimitedWithBinding(env.DB, ip, 10, 60, "draft-batch-delete", env.RATE_LIMITER_DRAFTS)
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  let body: { ids?: unknown }
  try {
    body = await request.json() as { ids?: unknown }
  } catch {
    return json({ error: "Invalid JSON body" }, 400, cors)
  }

  const rawIds = body?.ids
  if (!Array.isArray(rawIds)) return json({ error: "Missing ids" }, 400, cors)

  const ids = [...new Set(rawIds.filter((id): id is string => typeof id === "string" && id.length > 0))]
  if (ids.length === 0) return json({ error: "Missing ids" }, 400, cors)
  if (ids.length > MAX_BATCH_DELETE) {
    return json({ error: `Too many ids (max ${MAX_BATCH_DELETE})` }, 400, cors)
  }

  try {
    const placeholders = ids.map(() => "?").join(",")
    const owned = await env.DB.prepare(
      `SELECT id FROM drafts WHERE user_id = ? AND document_version = 2 AND id IN (${placeholders})`,
    ).bind(userId, ...ids).all<{ id: string }>()
    if ((owned.results?.length ?? 0) !== ids.length) {
      return json({ error: "One or more documents were not found" }, 404, cors)
    }
    for (const id of ids) {
      const status = await deleteDraftResource(env.DB, env.DATA_BUCKET, id, userId, userId)
      if (status !== "ok") throw new Error(`Failed to delete ${id}`)
    }
    return json({ success: true, deleted: ids.length }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete drafts", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
