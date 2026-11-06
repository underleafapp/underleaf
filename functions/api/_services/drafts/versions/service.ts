import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import type { User } from "../../../utils/auth"
import type { AgentActor } from "../../../auth/agent-service"
import type { ApiEnv, ObjectStorageEnv } from "../../../types/environment"
import type { Logger } from "../../../utils/logger"
import { getCorsHeaders, json } from "../../../utils/response"
import { isRateLimited } from "../../../utils/rate-limit"
import { decodePathSegment } from "../../../utils/request"

type Env = ApiEnv & ObjectStorageEnv
type SessionUser = { user: User; actor?: AgentActor }

/** A person's saves this close together read as one editing session. */
export const VERSION_SESSION_GAP_MS = 10 * 60 * 1000
const MAX_PAGE = 100
const SCAN_BATCH = 500

interface CommitRow {
  version: number
  committed_at: number
  object_key: string
  actor_type: string | null
  actor_name: string | null
  actor_grant_id: string | null
  grant_name: string | null
  summary: string | null
}

export interface VersionEntry {
  version: number
  createdAt: number
  actor: { type: "user" | "agent" | "unknown"; name?: string; grantId?: string }
  summary: string
  /** The oldest version folded into this entry when saves are grouped. */
  fromVersion: number
  /** How many saved versions this entry stands for. */
  versionCount: number
}

function entryOf(row: CommitRow): VersionEntry {
  const type = row.actor_type === "agent" || row.actor_type === "user" ? row.actor_type : "unknown"
  const name = row.actor_name ?? row.grant_name ?? undefined
  const summary = row.summary ?? (row.version === 1 ? "Created" : type === "agent" ? "Agent edit" : "Edited")
  return {
    version: row.version,
    createdAt: row.committed_at,
    actor: { type, ...(name ? { name } : {}), ...(row.actor_grant_id ? { grantId: row.actor_grant_id } : {}) },
    summary,
    fromVersion: row.version,
    versionCount: 1,
  }
}

/**
 * Fold a person's consecutive saves (newest first) into editing sessions.
 * Agent versions always stay separate so each agent step can be rolled back.
 */
export function groupVersions(entries: VersionEntry[]): VersionEntry[] {
  const grouped: Array<{ entry: VersionEntry; oldestAt: number }> = []
  const editedByPerson = (entry: VersionEntry) => entry.actor.type !== "agent" && entry.version !== 1 && entry.summary === "Edited"
  for (const entry of entries) {
    const last = grouped[grouped.length - 1]
    if (last && editedByPerson(entry) && editedByPerson(last.entry)
      && entry.actor.type === last.entry.actor.type && entry.actor.name === last.entry.actor.name
      && last.oldestAt - entry.createdAt <= VERSION_SESSION_GAP_MS) {
      last.entry.fromVersion = entry.version
      last.entry.versionCount += 1
      last.oldestAt = entry.createdAt
    } else grouped.push({ entry: { ...entry }, oldestAt: entry.createdAt })
  }
  return grouped.map(({ entry }) => entry)
}

async function draftOwner(env: Env, userId: string, draftId: string) {
  return env.DB.prepare("SELECT version FROM drafts WHERE id = ? AND user_id = ? AND document_version = 2")
    .bind(draftId, userId).first<{ version: number }>()
}

function commitsQuery(env: Env, userId: string, draftId: string, beforeVersion: number | null, limit: number) {
  return env.DB.prepare(
    `SELECT c.version, c.committed_at, c.object_key, c.actor_type, c.actor_name, c.actor_grant_id, c.summary,
            g.name AS grant_name
     FROM draft_commits c
     LEFT JOIN agent_grants g ON g.id = c.actor_grant_id AND g.user_id = c.user_id
     WHERE c.user_id = ? AND c.draft_id = ? AND (? IS NULL OR c.version < ?)
     ORDER BY c.version DESC, c.committed_at DESC
     LIMIT ?`,
  ).bind(userId, draftId, beforeVersion, beforeVersion, limit).all<CommitRow>()
}

async function prelude(request: Request, env: Env, rawDraftId: string | undefined, sessionUser: SessionUser | null) {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 120, 60, "versions")
  if (limited) return { ok: false as const, response: json({ error: "Too many requests" }, 429, cors) }
  if (!sessionUser) return { ok: false as const, response: json({ error: "Authentication required" }, 401, cors) }
  const draftId = rawDraftId ? decodePathSegment(rawDraftId) : null
  if (!draftId) return { ok: false as const, response: json({ error: "Invalid draft id" }, 400, cors) }
  const draft = await draftOwner(env, sessionUser.user.id, draftId)
  if (!draft) return { ok: false as const, response: json({ error: "V2 document not found" }, 404, cors) }
  return { ok: true as const, cors, draftId, userId: sessionUser.user.id, currentVersion: draft.version }
}

/** GET /api/drafts/:id/versions?limit=&before=&group=0 — every saved version, newest first. */
export async function handleVersionList(
  request: Request,
  env: Env,
  rawDraftId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const ready = await prelude(request, env, rawDraftId, sessionUser)
  if (!ready.ok) return ready.response
  const { cors, draftId, userId, currentVersion } = ready
  const url = new URL(request.url)
  const limit = Math.min(MAX_PAGE, Math.max(1, Number.parseInt(url.searchParams.get("limit") ?? "50", 10) || 50))
  const beforeRaw = url.searchParams.get("before")
  const before = beforeRaw === null ? null : Number.parseInt(beforeRaw, 10)
  if (before !== null && (!Number.isSafeInteger(before) || before < 1)) return json({ error: "Invalid cursor" }, 400, cors)
  const group = url.searchParams.get("group") !== "0"

  try {
    const entries: VersionEntry[] = []
    let cursor = before
    let exhausted = false
    // Grouping folds many rows into one entry, so scan until the page is full.
    while (true) {
      const scan = group ? SCAN_BATCH : limit + 1
      const rows = (await commitsQuery(env, userId, draftId, cursor, scan)).results ?? []
      entries.push(...rows.map(entryOf))
      if (rows.length < scan) { exhausted = true; break }
      cursor = rows[rows.length - 1].version
      if ((group ? groupVersions(entries).length : entries.length) > limit) break
    }
    const page = group ? groupVersions(entries) : entries
    // The last grouped entry may continue past the scanned rows; only a full
    // entry is returned, and the cursor resumes right after it.
    const complete = exhausted ? page : page.slice(0, Math.max(1, page.length - 1))
    const versions = complete.slice(0, limit)
    const more = versions.length < page.length || !exhausted
    const oldest = versions[versions.length - 1]
    return json({
      currentVersion,
      versions,
      ...(more && oldest ? { nextCursor: String(oldest.fromVersion) } : {}),
    }, 200, cors)
  } catch (error) {
    logger.error("Failed to list versions", { error, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

/** GET /api/drafts/:id/versions/:version — one saved version with its full document. */
export async function handleVersionGet(
  request: Request,
  env: Env,
  rawDraftId: string | undefined,
  rawVersion: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const ready = await prelude(request, env, rawDraftId, sessionUser)
  if (!ready.ok) return ready.response
  const { cors, draftId, userId } = ready
  const version = Number.parseInt(rawVersion ?? "", 10)
  if (!Number.isSafeInteger(version) || version < 1 || String(version) !== rawVersion) return json({ error: "Invalid version" }, 400, cors)
  try {
    const row = await env.DB.prepare(
      `SELECT c.version, c.committed_at, c.object_key, c.actor_type, c.actor_name, c.actor_grant_id, c.summary,
              g.name AS grant_name
       FROM draft_commits c
       LEFT JOIN agent_grants g ON g.id = c.actor_grant_id AND g.user_id = c.user_id
       WHERE c.user_id = ? AND c.draft_id = ? AND c.version = ?
       ORDER BY c.committed_at DESC LIMIT 1`,
    ).bind(userId, draftId, version).first<CommitRow>()
    if (!row) return json({ error: "That version does not exist", code: "VERSION_NOT_FOUND" }, 404, cors)
    const object = await env.DATA_BUCKET.get(row.object_key)
    if (!object) return json({ error: "That version is no longer stored", code: "VERSION_UNAVAILABLE" }, 410, cors)
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(await object.json<unknown>())
    if (!parsed.success) return json({ error: "That version failed validation", code: "DOCUMENT_INVALID" }, 500, cors)
    return json({ ...entryOf(row), document: parsed.data }, 200, cors)
  } catch (error) {
    logger.error("Failed to read version", { error, draftId, version })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
