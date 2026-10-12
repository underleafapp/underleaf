import { getContextSessionUser, type User } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/response"
import { deleteDraftResources } from "../utils/drafts"
import { isRateLimitedWithBinding } from "../utils/rate-limit"
import type { DraftApiEnv } from "../types/environment"
import { getLogger } from "../types/context"
import { parseJsonBody } from "../utils/request"
import { draftIdSchema } from "../utils/request-schemas"
import { mapDraftMeta } from "../../../src/editor/document/draft-meta"
import { z } from "zod"
import type { Logger } from "../utils/logger"
import type { AgentActor } from "../auth/agent-service"

type Env = DraftApiEnv

const MAX_BATCH_DELETE = 100
const MAX_DRAFT_LIST = 100

interface DraftListRow {
  id: string
  title: string
  updated_at: number
  node_count: number
  version: number
  document_version: number
  starred_at: number | null
  trashed_at: number | null
}

const batchDeleteSchema = z.object({ ids: z.array(draftIdSchema).min(1).max(MAX_BATCH_DELETE) })

type SessionUser = { user: User; actor?: AgentActor }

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

export async function handleDraftList(
  request: Request,
  env: Env,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimitedWithBinding(env.DB, ip, 60, 60, "draft-list", env.RATE_LIMITER_DRAFTS)
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  try {
    const url = new URL(request.url)
    const cursor = decodeCursor(url.searchParams.get("cursor"))
    const trashPredicate = trashClause(request)
    const rows = cursor
      ? await env.DB.prepare(
        `SELECT id, title, updated_at, node_count, version, document_version, starred_at, trashed_at FROM drafts WHERE user_id = ? AND document_version = 2${trashPredicate} AND (updated_at < ? OR (updated_at = ? AND id < ?)) ORDER BY updated_at DESC, id DESC LIMIT ?`
      ).bind(userId, cursor.updatedAt, cursor.updatedAt, cursor.id, MAX_DRAFT_LIST).all<DraftListRow>()
      : await env.DB.prepare(
        `SELECT id, title, updated_at, node_count, version, document_version, starred_at, trashed_at FROM drafts WHERE user_id = ? AND document_version = 2${trashPredicate} ORDER BY updated_at DESC, id DESC LIMIT ?`
      ).bind(userId, MAX_DRAFT_LIST).all<DraftListRow>()

    const drafts = (rows.results ?? [])
      .filter((r) => r.document_version === 2)
      .map((r) => mapDraftMeta({
        id: r.id,
        title: r.title,
        updatedAt: r.updated_at,
        nodeCount: r.node_count,
        version: r.version ?? 1,
        starred: Boolean(r.starred_at),
        trashed: Boolean(r.trashed_at),
        starredAt: r.starred_at ?? null,
        trashedAt: r.trashed_at ?? null,
      }))
      .filter((draft) => draft !== null)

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

export async function handleDraftBatchDelete(
  request: Request,
  env: Env,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimitedWithBinding(env.DB, ip, 10, 60, "draft-batch-delete", env.RATE_LIMITER_DRAFTS)
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const parsedBody = await parseJsonBody(request, batchDeleteSchema, 64 * 1024, cors)
  if (!parsedBody.ok) return parsedBody.response
  const ids = [...new Set(parsedBody.data.ids)]

  try {
    const placeholders = ids.map(() => "?").join(",")
    const owned = await env.DB.prepare(
      `SELECT id FROM drafts WHERE user_id = ? AND document_version = 2 AND id IN (${placeholders})`,
    ).bind(userId, ...ids).all<{ id: string }>()
    if ((owned.results?.length ?? 0) !== ids.length) {
      return json({ error: "One or more documents were not found" }, 404, cors)
    }
    const status = await deleteDraftResources(env.DB, env.DATA_BUCKET, ids, userId, userId, sessionUser.actor)
    if (status !== "ok") throw new Error("Failed to delete one or more drafts")
    return json({ success: true, deleted: ids.length }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete drafts", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

/** Pages compatibility adapters for direct endpoint tests and local tooling. */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const sessionUser = await getContextSessionUser(context).catch(() => null)
  return handleDraftList(context.request, context.env, sessionUser, getLogger(context))
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const sessionUser = await getContextSessionUser(context).catch(() => null)
  return handleDraftBatchDelete(context.request, context.env, sessionUser, getLogger(context))
}
