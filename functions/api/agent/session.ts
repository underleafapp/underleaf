import type { Logger } from "../utils/logger"

export interface SessionV3Record {
  userId: string
  id: string
  draftId: string
  conversationTitle: string
  activeTurnId?: string
  providerContextRef?: string
  createdAt: number
  updatedAt: number
}

export type SessionDraftValidation =
  | { ok: true; draftId?: string }
  | { ok: false; code: "SESSION_NOT_FOUND" | "SESSION_DRAFT_MISMATCH" }

/** Validate owner/draft association before accepting or resuming a turn. */
export async function validateSessionDraft(
  db: D1Database,
  userId: string,
  sessionId: string,
  draftId?: string,
): Promise<SessionDraftValidation> {
  const row = await db.prepare(
    "SELECT draft_id FROM chat_sessions_v3 WHERE user_id = ? AND id = ?",
  ).bind(userId, sessionId).first<{ draft_id?: string | null }>()

  if (!row) return { ok: false, code: "SESSION_NOT_FOUND" }
  if (draftId && row.draft_id && row.draft_id !== draftId) {
    return { ok: false, code: "SESSION_DRAFT_MISMATCH" }
  }
  return { ok: true, ...(row.draft_id ? { draftId: row.draft_id } : {}) }
}

export async function getSessionV3(
  db: D1Database,
  userId: string,
  sessionId: string,
): Promise<SessionV3Record | null> {
  const row = await db.prepare(
    "SELECT * FROM chat_sessions_v3 WHERE user_id = ? AND id = ?",
  ).bind(userId, sessionId).first<Record<string, unknown>>()

  if (!row) return null

  return {
    userId: String(row.user_id),
    id: String(row.id),
    draftId: String(row.draft_id),
    conversationTitle: String(row.conversation_title || "Untitled Chat"),
    activeTurnId: typeof row.active_turn_id === "string" && row.active_turn_id ? row.active_turn_id : undefined,
    providerContextRef: typeof row.provider_context_ref === "string" && row.provider_context_ref ? row.provider_context_ref : undefined,
    createdAt: (Number(row.created_at) || 0) * 1000,
    updatedAt: (Number(row.updated_at) || 0) * 1000,
  }
}

export async function upsertSessionV3(
  db: D1Database,
  input: {
    userId: string
    sessionId: string
    draftId: string
    conversationTitle: string
    activeTurnId?: string | null
    providerContextRef?: string | null
  },
): Promise<void> {
  await db.prepare(
    `INSERT INTO chat_sessions_v3 (user_id, id, draft_id, conversation_title, active_turn_id, provider_context_ref, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, unixepoch(), unixepoch())
     ON CONFLICT (user_id, id) DO UPDATE SET
       draft_id = excluded.draft_id,
       conversation_title = excluded.conversation_title,
       active_turn_id = excluded.active_turn_id,
       provider_context_ref = COALESCE(excluded.provider_context_ref, chat_sessions_v3.provider_context_ref),
       updated_at = unixepoch()`,
  ).bind(
    input.userId,
    input.sessionId,
    input.draftId,
    input.conversationTitle,
    input.activeTurnId ?? null,
    input.providerContextRef ?? null,
  ).run()
}

export async function updateSessionProviderContextRef(
  db: D1Database,
  userId: string,
  sessionId: string,
  providerContextRef: string,
): Promise<void> {
  await db.prepare(
    "UPDATE chat_sessions_v3 SET provider_context_ref = ?, updated_at = unixepoch() WHERE user_id = ? AND id = ?",
  ).bind(providerContextRef, userId, sessionId).run()
}

export interface DeleteSessionResult {
  ok: boolean
  code?: "SESSION_NOT_FOUND" | "SESSION_BUSY" | "INTERNAL_ERROR"
}

export async function deleteSessionV3(
  db: D1Database,
  bucket: R2Bucket | undefined,
  userId: string,
  sessionId: string,
  logger?: Logger,
): Promise<DeleteSessionResult> {
  const session = await getSessionV3(db, userId, sessionId)
  if (!session) return { ok: false, code: "SESSION_NOT_FOUND" }

  // Check if session has active turn
  const activeTurn = await db.prepare(
    `SELECT turn_id, status FROM chat_turns_v3
     WHERE user_id = ? AND session_id = ?
       AND status IN ('queued', 'running', 'waiting_user', 'waiting_compile', 'waiting_continue')
     LIMIT 1`,
  ).bind(userId, sessionId).first<{ turn_id: string; status: string }>()

  if (activeTurn) {
    return { ok: false, code: "SESSION_BUSY" }
  }

  // Find all referenced R2 checkpoints for turns in this session
  const turnRows = await db.prepare(
    "SELECT r2_checkpoint_key FROM chat_turns_v3 WHERE user_id = ? AND session_id = ? AND r2_checkpoint_key IS NOT NULL",
  ).bind(userId, sessionId).all<{ r2_checkpoint_key: string }>()

  const checkpointKeys = (turnRows.results ?? [])
    .map((r) => r.r2_checkpoint_key)
    .filter((k): k is string => Boolean(k))

  if (session.providerContextRef) {
    checkpointKeys.push(session.providerContextRef)
  }

  // Clean up R2 checkpoints in background / parallel
  if (bucket && checkpointKeys.length > 0) {
    await Promise.allSettled(
      checkpointKeys.map((key) => bucket.delete(key).catch(() => undefined)),
    )
  }

  // Atomic cascade delete in D1
  await db.batch([
    db.prepare("DELETE FROM chat_messages_v3 WHERE user_id = ? AND session_id = ?").bind(userId, sessionId),
    db.prepare("DELETE FROM chat_turns_v3 WHERE user_id = ? AND session_id = ?").bind(userId, sessionId),
    db.prepare("DELETE FROM chat_sessions_v3 WHERE user_id = ? AND id = ?").bind(userId, sessionId),
  ])

  logger?.info("Session v3 cascade deleted", { userId, sessionId })
  return { ok: true }
}
