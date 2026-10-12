import type { AgentActor } from "../auth/agent-service"
import { AGENT_CHANGE_RETENTION_MS } from "../auth/agent-service"

export type ChangeEventType =
  | "document.saved"
  | "document.metadata_updated"
  | "document.deleted"
  | "history.snapshot_created"
  | "history.snapshot_deleted"
  | "template.saved"
  | "template.deleted"
  | "template.published"
  | "template.updated"
  | "template.unpublished"

export interface ChangeEventInput {
  userId: string
  type: ChangeEventType
  actor: AgentActor
  occurredAt: number
  draftId?: string | null
  serverVersion?: number | null
  payload?: Record<string, unknown>
  onlyIfDraftPointer?: { objectKey: string; serverVersion: number }
  onlyIfDraftExists?: boolean
  onlyIfDraftMetadata?:
    | { starredAt: number | null; trashedAt?: number | null }
    | { starredAt?: number | null; trashedAt: number | null }
  onlyIfPreviousStatementChanged?: boolean
}

export interface ChangeEventRow {
  sequence: number
  id: string
  event_type: ChangeEventType
  occurred_at: number
  actor_type: "user" | "agent"
  actor_user_id: string
  actor_grant_id: string | null
  actor_name: string | null
  draft_id: string | null
  server_version: number | null
  payload_json: string
}

export interface ChangeCursor {
  userId: string
  sequence: number
  issuedAt: number
}

export interface ChangeFeedEntry {
  cursor: string
  id: string
  type: ChangeEventType
  occurredAt: number
  actor: { type: "user" | "agent"; userId: string; grantId?: string; name?: string }
  operationId?: string
  documentId?: string
  serverVersion?: number
  metadata?: Record<string, unknown>
}

export interface ChangeFeedPage {
  changes: ChangeFeedEntry[]
  nextCursor: string
  hasMore: boolean
  resetRequired: boolean
}

/** Build an outbox statement to execute in the caller's D1 commit batch. */
export function changeEventStatement(db: D1Database, input: ChangeEventInput): D1PreparedStatement {
  const guards = [
    ...(input.onlyIfPreviousStatementChanged ? ["changes() > 0"] : []),
    ...(input.onlyIfDraftExists ? ["EXISTS (SELECT 1 FROM drafts WHERE id = ? AND user_id = ?)"] : []),
    ...(input.onlyIfDraftPointer ? ["EXISTS (SELECT 1 FROM drafts WHERE id = ? AND user_id = ? AND object_key = ? AND version = ?)"] : []),
    ...(input.onlyIfDraftMetadata ? [
      `EXISTS (SELECT 1 FROM drafts WHERE id = ? AND user_id = ?${
        input.onlyIfDraftMetadata.starredAt === undefined ? "" : " AND starred_at IS ?"
      }${input.onlyIfDraftMetadata.trashedAt === undefined ? "" : " AND trashed_at IS ?"})`,
    ] : []),
  ]
  const where = guards.length ? ` WHERE ${guards.join(" AND ")}` : ""
  const insert = `INSERT INTO draft_change_events
       (id, user_id, event_type, occurred_at, actor_type, actor_user_id, actor_grant_id, actor_name,
        draft_id, server_version, payload_json)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${where}`
  const values: Array<string | number | null> = [
    crypto.randomUUID(),
    input.userId,
    input.type,
    input.occurredAt,
    input.actor.type,
    input.actor.userId,
    input.actor.grantId ?? null,
    input.actor.name ?? null,
    input.draftId ?? null,
    input.serverVersion ?? null,
    JSON.stringify(input.payload ?? {}),
  ]
  if (input.onlyIfDraftExists) values.push(input.draftId ?? null, input.userId)
  if (input.onlyIfDraftPointer) {
    values.push(input.draftId ?? null, input.userId, input.onlyIfDraftPointer.objectKey, input.onlyIfDraftPointer.serverVersion)
  }
  if (input.onlyIfDraftMetadata) {
    values.push(input.draftId ?? null, input.userId)
    if (input.onlyIfDraftMetadata.starredAt !== undefined) values.push(input.onlyIfDraftMetadata.starredAt)
    if (input.onlyIfDraftMetadata.trashedAt !== undefined) values.push(input.onlyIfDraftMetadata.trashedAt)
  }
  return db.prepare(insert).bind(...values)
}

export function encodeChangeCursor(cursor: ChangeCursor): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, ...cursor }))
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

export function decodeChangeCursor(value: string): ChangeCursor | null {
  if (!value || value.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(value)) return null
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4))
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes))
    if (!parsed || typeof parsed !== "object") return null
    const record = parsed as Record<string, unknown>
    return record.v === 1 && typeof record.userId === "string"
      && Number.isSafeInteger(record.sequence) && (record.sequence as number) >= 0
      && Number.isSafeInteger(record.issuedAt) && (record.issuedAt as number) > 0
      ? { userId: record.userId, sequence: record.sequence as number, issuedAt: record.issuedAt as number }
      : null
  } catch {
    return null
  }
}

function parsePayload(value: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(value)
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid change event payload")
  return parsed as Record<string, unknown>
}

function mapEvent(row: ChangeEventRow, userId: string, issuedAt: number): ChangeFeedEntry {
  const actor: ChangeFeedEntry["actor"] = { type: row.actor_type, userId: row.actor_user_id }
  if (row.actor_grant_id) actor.grantId = row.actor_grant_id
  if (row.actor_name) actor.name = row.actor_name
  const entry: ChangeFeedEntry = {
    cursor: encodeChangeCursor({ userId, sequence: row.sequence, issuedAt }),
    id: row.id,
    type: row.event_type,
    occurredAt: row.occurred_at,
    actor,
  }
  if (row.draft_id) entry.documentId = row.draft_id
  if (row.server_version !== null) entry.serverVersion = row.server_version
  const payload = parsePayload(row.payload_json)
  if (typeof payload.operationId === "string" && payload.operationId.length > 0 && payload.operationId.length <= 128) {
    entry.operationId = payload.operationId
  }
  if (Object.keys(payload).length > 0) entry.metadata = payload
  return entry
}

/** Read only the caller's events, pruning data beyond the published retention window. */
export async function readChangeFeed(
  db: D1Database,
  userId: string,
  rawCursor: string | null,
  limit: number,
  now = Date.now(),
): Promise<ChangeFeedPage | { invalidCursor: true }> {
  const cutoff = now - AGENT_CHANGE_RETENTION_MS
  const parsedCursor = rawCursor ? decodeChangeCursor(rawCursor) : null
  if (rawCursor && !parsedCursor) return { invalidCursor: true }
  if (parsedCursor && (parsedCursor.userId !== userId || parsedCursor.issuedAt > now + 300_000)) {
    return { invalidCursor: true }
  }

  await db.prepare("DELETE FROM draft_change_events WHERE occurred_at < ?").bind(cutoff).run()
  const highWater = await db.prepare("SELECT COALESCE(MAX(sequence), 0) AS sequence FROM draft_change_events")
    .first<{ sequence: number }>()
  const latestSequence = highWater?.sequence ?? 0

  if (parsedCursor && parsedCursor.issuedAt < cutoff) {
    return {
      changes: [],
      nextCursor: encodeChangeCursor({ userId, sequence: latestSequence, issuedAt: now }),
      hasMore: false,
      resetRequired: true,
    }
  }
  if (parsedCursor && parsedCursor.sequence > latestSequence) return { invalidCursor: true }

  const after = parsedCursor?.sequence ?? 0
  const rows = await db.prepare(
    `SELECT sequence, id, event_type, occurred_at, actor_type, actor_user_id,
            actor_grant_id, actor_name, draft_id, server_version, payload_json
     FROM draft_change_events
     WHERE user_id = ? AND sequence > ? AND occurred_at >= ?
     ORDER BY sequence ASC LIMIT ?`,
  ).bind(userId, after, cutoff, limit + 1).all<ChangeEventRow>()
  const found = rows.results ?? []
  const hasMore = found.length > limit
  const pageRows = found.slice(0, limit)
  const changes = pageRows.map((row) => mapEvent(row, userId, now))
  const nextSequence = hasMore ? pageRows[pageRows.length - 1]?.sequence ?? after : latestSequence
  return {
    changes,
    nextCursor: encodeChangeCursor({ userId, sequence: nextSequence, issuedAt: now }),
    hasMore,
    resetRequired: false,
  }
}
