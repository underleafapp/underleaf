import { getSessionUser, type User } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/response"
import { isRateLimitedWithBinding } from "../../../utils/rate-limit"
import { readJsonBody } from "../../../utils/limits"
import type { ApiEnv, DraftRateLimitEnv } from "../../../types/environment"
import { getLogger } from "../../../types/context"
import type { Logger } from "../../../utils/logger"
import type { AgentActor } from "../../../auth/agent-service"
import { changeEventStatement } from "../../../utils/change-feed"

type Env = ApiEnv & DraftRateLimitEnv

const MAX_BATCH_METADATA = 100
const MAX_METADATA_BODY = 64 * 1024

interface DraftMetadataRow {
  id: string
  starred_at: number | null
  trashed_at: number | null
}

type SessionUser = { user: User; actor?: AgentActor }

/**
 * Update server-backed sidebar metadata without touching document versions.
 * The operation is deliberately partial: omitted flags keep their current
 * value, allowing clients to update starred and trash state independently.
 */
export async function handleDraftMetadata(
  request: Request,
  env: Env,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimitedWithBinding(
    env.DB,
    ip,
    60,
    60,
    "draft-metadata",
    env.RATE_LIMITER_DRAFTS,
  )
  if (limited) {
    return json({ error: "Too many requests", retryAfter }, 429, {
      ...cors,
      "Retry-After": String(retryAfter ?? 60),
    })
  }

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const parsed = await readJsonBody<{ ids?: unknown; starred?: unknown; trashed?: unknown }>(request, MAX_METADATA_BODY)
  if (!parsed.ok) {
    const headers = new Headers(parsed.response.headers)
    for (const [key, value] of Object.entries(cors)) headers.set(key, value)
    return new Response(parsed.response.body, {
      status: parsed.response.status,
      statusText: parsed.response.statusText,
      headers,
    })
  }
  const body = parsed.body

  if (!body || !Array.isArray(body.ids)) return json({ error: "Missing ids" }, 400, cors)
  const ids = [...new Set(body.ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0))]
  if (ids.length === 0) return json({ error: "Missing ids" }, 400, cors)
  if (ids.length > MAX_BATCH_METADATA) {
    return json({ error: `Too many ids (max ${MAX_BATCH_METADATA})` }, 400, cors)
  }

  const hasStarred = body.starred !== undefined
  const hasTrashed = body.trashed !== undefined
  if (!hasStarred && !hasTrashed) {
    return json({ error: "At least one of starred or trashed is required" }, 400, cors)
  }
  if ((hasStarred && typeof body.starred !== "boolean") || (hasTrashed && typeof body.trashed !== "boolean")) {
    return json({ error: "starred and trashed must be booleans" }, 400, cors)
  }

  try {
    const placeholders = ids.map(() => "?").join(",")
    const owned = await env.DB.prepare(
      `SELECT id, starred_at, trashed_at FROM drafts WHERE user_id = ? AND document_version = 2 AND id IN (${placeholders})`,
    ).bind(userId, ...ids).all<DraftMetadataRow>()
    if ((owned.results?.length ?? 0) !== ids.length) {
      return json({ error: "One or more documents were not found" }, 404, cors)
    }

    const now = Date.now()
    const assignments: string[] = []
    const values: unknown[] = []
    if (hasStarred) {
      assignments.push("starred_at = ?")
      values.push(body.starred ? now : null)
    }
    if (hasTrashed) {
      assignments.push("trashed_at = ?")
      values.push(body.trashed ? now : null)
    }
    values.push(userId, ...ids)
    const update = env.DB.prepare(
      `UPDATE drafts SET ${assignments.join(", ")} WHERE user_id = ? AND document_version = 2 AND id IN (${placeholders})`,
    ).bind(...values)

    const actor = sessionUser.actor ?? { type: "user" as const, userId, name: sessionUser.user.name ?? undefined }
    const events = owned.results.flatMap((row) => {
      const starredAt = hasStarred ? (body.starred ? now : null) : row.starred_at
      const trashedAt = hasTrashed ? (body.trashed ? now : null) : row.trashed_at
      if (starredAt === row.starred_at && trashedAt === row.trashed_at) return []
      return [changeEventStatement(env.DB, {
        userId,
        draftId: row.id,
        type: "document.metadata_updated",
        occurredAt: now,
        actor,
        payload: { starred: Boolean(starredAt), trashed: Boolean(trashedAt) },
        onlyIfDraftMetadata: hasStarred && hasTrashed
          ? { starredAt, trashedAt }
          : hasStarred ? { starredAt } : { trashedAt },
      })]
    })
    await env.DB.batch([update, ...events])

    const updated = await env.DB.prepare(
      `SELECT id, starred_at, trashed_at FROM drafts WHERE user_id = ? AND document_version = 2 AND id IN (${placeholders})`,
    ).bind(userId, ...ids).all<DraftMetadataRow>()

    const byId = new Map((updated.results ?? []).map((row) => [row.id, row]))
    const drafts = ids.map((id) => {
      const row = byId.get(id)
      return {
        id,
        starred: Boolean(row?.starred_at),
        trashed: Boolean(row?.trashed_at),
        starredAt: row?.starred_at ?? null,
        trashedAt: row?.trashed_at ?? null,
      }
    })
    return json({ success: true, updated: ids.length, drafts }, 200, cors)
  } catch (err) {
    logger.error("Failed to update draft metadata", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

/** Pages compatibility adapter for direct endpoint tests and local tooling. */
export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleDraftMetadata(context.request, context.env, sessionUser, getLogger(context))
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}
