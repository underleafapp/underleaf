import type { Session, SessionMessagePart } from "./types"
import { CONTINUATION_CLAIM_LEASE_MS, CONTINUATION_TOKEN_TTL_MS, MAX_AUTO_CONTINUATIONS, MAX_MESSAGES, MAX_SESSION_NODES } from "./constants"
import { repairToolCallOrdering } from "./messages"
import { documentContentSchema, publishingSchema, variableSchema } from "../utils/document-validation"
import { validateAgentState } from "./document"
import type { Logger } from "../utils/logger"
import { normalizeAgentMessages } from "../../../src/types/agent-protocol"

const SESSION_WRITE_LEASE_MS = 4 * 60 * 1000

export interface SessionWriteClaim {
  exists: boolean
  claimId: string | null
}

export type SessionDraftValidation =
  | { ok: true; draftId?: string }
  | { ok: false; code: "SESSION_NOT_FOUND" | "SESSION_DRAFT_MISMATCH" }

/** Validate owner/draft association before accepting a turn. */
export async function validateSessionDraft(
  db: D1Database,
  userId: string,
  sessionId: string,
  draftId?: string,
): Promise<SessionDraftValidation> {
  const row = await db.prepare(
    "SELECT draft_id FROM chat_sessions WHERE user_id = ? AND id = ?",
  ).bind(userId, sessionId).first<{ draft_id?: string | null }>()
  if (!row) return { ok: false, code: "SESSION_NOT_FOUND" }
  if (draftId && row.draft_id && row.draft_id !== draftId) {
    return { ok: false, code: "SESSION_DRAFT_MISMATCH" }
  }
  return { ok: true, ...(row.draft_id ? { draftId: row.draft_id } : {}) }
}

/**
 * Claim an existing session before running a normal agent turn. D1 is the
 * serialization point shared by all Workers; an in-memory mutex would allow
 * two isolates to load and overwrite the same session concurrently.
 */
export async function claimSessionWrite(
  db: D1Database,
  userId: string,
  sessionId: string,
  nowMs = Date.now(),
): Promise<SessionWriteClaim> {
  const existing = await db.prepare(
    "SELECT id FROM chat_sessions WHERE user_id = ? AND id = ?",
  ).bind(userId, sessionId).first<{ id: string }>()
  if (!existing) return { exists: false, claimId: null }

  const claimId = crypto.randomUUID()
  const now = Math.floor(nowMs / 1000)
  const expires = Math.floor((nowMs + SESSION_WRITE_LEASE_MS) / 1000)
  const claimed = await db.prepare(
    `INSERT INTO chat_session_write_locks (user_id, session_id, claim_id, claimed_until)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, session_id) DO UPDATE SET
       claim_id = excluded.claim_id,
       claimed_until = excluded.claimed_until
     WHERE chat_session_write_locks.claimed_until <= ?
     RETURNING claim_id`,
  ).bind(userId, sessionId, claimId, expires, now).first<{ claim_id: string }>()
  return { exists: true, claimId: claimed?.claim_id === claimId ? claimId : null }
}

export async function releaseSessionWrite(
  db: D1Database,
  userId: string,
  sessionId: string,
  claimId: string,
): Promise<void> {
  await db.prepare(
    "DELETE FROM chat_session_write_locks WHERE user_id = ? AND session_id = ? AND claim_id = ?",
  ).bind(userId, sessionId, claimId).run()
}

export async function loadSession(
  db: D1Database,
  userId: string,
  sessionId: string,
  body: { content?: unknown[]; title?: string; publishing?: Record<string, unknown>; variables?: unknown; draftId?: string; message?: string; continuationToken?: string; documentRevision?: number; documentCloudVersion?: number; documentDigest?: string },
  extractCleanTitle: (msg?: string) => string,
): Promise<Session | null> {
  const row = await db.prepare(
    "SELECT * FROM chat_sessions WHERE user_id = ? AND id = ?"
  ).bind(userId, sessionId).first<any>()

  if (!row) return null

  let savedContent: unknown[]
  try {
    savedContent = JSON.parse(row.content)
  } catch {
    return null
  }
  const parsedSavedContent = documentContentSchema.safeParse(savedContent)
  if (!parsedSavedContent.success) return null
  let rawMessages: unknown
  try {
    rawMessages = JSON.parse(row.messages)
  } catch {
    rawMessages = []
  }
  const messages = normalizeAgentMessages(rawMessages) as Session["messages"]
  let publishing: Record<string, unknown>
  try {
    publishing = JSON.parse(row.publishing)
  } catch {
    publishing = {}
  }
  let variables: unknown[]
  try {
    variables = row.variables ? JSON.parse(row.variables) : []
  } catch {
    variables = []
  }
  if (!variableSchema.array().safeParse(variables).success) return null
  let lessons: string[] | undefined
  try {
    lessons = row.lessons ? JSON.parse(row.lessons) : undefined
  } catch {
    lessons = undefined
  }

  const session: Session = {
    id: row.id,
    revision: typeof row.revision === "number" ? row.revision : 1,
    draftId: row.draft_id ?? undefined,
    messages,
    content: parsedSavedContent.data,
    title: typeof row.title === "string" ? row.title : "Untitled Chat",
    conversationTitle: typeof row.conversation_title === "string" && row.conversation_title.trim()
      ? row.conversation_title
      : undefined,
    publishing: publishingSchema.parse(publishing),
    variables: variableSchema.array().parse(variables),
    documentRevision: typeof row.document_revision === "number" ? row.document_revision : undefined,
    documentCloudVersion: typeof row.document_cloud_version === "number" ? row.document_cloud_version : undefined,
    documentDigest: typeof row.document_digest === "string" ? row.document_digest : undefined,
    status: row.status,
    updatedAt: row.updated_at * 1000,
    compilationFixCount: typeof row.compilation_fix_count === "number" ? row.compilation_fix_count : 0,
    turnIndex: row.turn_index ?? 0,
    lessons,
    agentContinuationToken: row.agent_continuation_token ?? null,
    agentContinuationReason: row.agent_continuation_reason ?? null,
    agentContinuationCount: row.agent_continuation_count ?? 0,
    agentContinuationExpiresAt: row.agent_continuation_expires_at ? row.agent_continuation_expires_at * 1000 : null,
    agentContinuationClaimId: row.agent_continuation_claim_id ?? null,
    agentContinuationClaimedUntil: row.agent_continuation_claimed_until ? row.agent_continuation_claimed_until * 1000 : null,
    activeTurnId: typeof row.active_turn_id === "string" ? row.active_turn_id : null,
    activeTurnStatus: row.active_turn_status ?? null,
    activeTurnErrorCode: typeof row.active_turn_error_code === "string" ? row.active_turn_error_code : null,
    activeTurnErrorMessage: typeof row.active_turn_error_message === "string" ? row.active_turn_error_message : null,
    activeTurnUpdatedAt: row.active_turn_updated_at ? row.active_turn_updated_at * 1000 : null,
  }

  if (body.draftId && session.draftId && body.draftId !== session.draftId) {
    return null
  }
  if (body.draftId && !session.draftId) {
    session.draftId = body.draftId
  }

  // Every fresh turn, including an automatic compilation-diagnosis turn,
  // starts from the document currently mounted in the browser. A SYSTEM
  // message is still a fresh turn: excluding it here left the session's
  // document digest and revision at the state from before the agent's own
  // edits. The next SSE result was then falsely rejected by the client as a
  // concurrent document change. Continuations are the sole exception because
  // they must resume the exact state persisted at the previous turn boundary.
  if (!body.continuationToken) {
    if (typeof body.title === "string") {
      session.title = body.title
    } else if (!session.title || session.title === "Untitled Document") {
      session.title = extractCleanTitle(body.message)
    }
    if (body.content !== undefined) {
      const parsedContent = documentContentSchema.safeParse(body.content)
      if (parsedContent.success) session.content = parsedContent.data
    }
    if (body.publishing !== undefined) {
      const parsedPublishing = publishingSchema.safeParse(body.publishing)
      if (parsedPublishing.success) session.publishing = parsedPublishing.data
    }
    if (body.variables !== undefined && variableSchema.array().safeParse(body.variables).success) session.variables = body.variables as Session["variables"]
    session.documentRevision = body.documentRevision
    session.documentCloudVersion = body.documentCloudVersion
    session.documentDigest = body.documentDigest
  }

  return session
}

export function createSession(
  body: { content?: unknown[]; title?: string; publishing?: Record<string, unknown>; variables?: unknown; draftId?: string; documentRevision?: number; documentCloudVersion?: number; documentDigest?: string },
  extractCleanTitle: (msg?: string) => string,
): Session {
  const content = documentContentSchema.parse(body.content ?? [])
  // A document title is already user-authored metadata. Only derive a title
  // when the caller did not provide one; running an existing title through the
  // prompt-title heuristic would silently change it on the first turn.
  const title = typeof body.title === "string"
    ? body.title
    : extractCleanTitle(content.length > 0 ? "Document" : "New Chat")
  return {
    id: crypto.randomUUID(),
    revision: 0,
    draftId: body.draftId,
    messages: [],
    content,
    title,
    conversationTitle: undefined,
    publishing: publishingSchema.parse(body.publishing ?? {}),
    variables: variableSchema.array().parse(body.variables ?? []),
    documentRevision: body.documentRevision,
    documentCloudVersion: body.documentCloudVersion,
    documentDigest: body.documentDigest,
    status: "active",
    updatedAt: Date.now(),
    compilationFixCount: 0,
    agentContinuationCount: 0,
  }
}

export async function saveSession(
  db: D1Database,
  userId: string,
  session: Session,
  logger: Logger,
): Promise<boolean> {
  try {
    if (session.content.length > MAX_SESSION_NODES) {
      logger.error("Refusing to persist an oversized agent document", { sessionId: session.id, nodeCount: session.content.length })
      return false
    }
    const state = validateAgentState({ content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [] })
    if (!state.success) {
      logger.error("Refusing to persist invalid agent document state", { sessionId: session.id, error: state.message })
      return false
    }

    // Defense in depth: never persist more messages than the cap allows, even
    // if a code path forgot to trim before saving. The front slice can cut into
    // the middle of a tool-call group, so repair the ordering afterwards.
    const messages = session.messages.length > MAX_MESSAGES
      ? repairToolCallOrdering(session.messages.slice(-MAX_MESSAGES))
      : session.messages
    const content = state.data.content

    // Image bytes are hydrated only for the active model request. Persist the
    // owner-scoped upload reference, never the potentially large data URL.
    const persistedMessages = messages.map((message) => {
      if (!Array.isArray(message.content)) return message
      return {
        ...message,
        content: message.content.map((part: SessionMessagePart) => {
          if (part?.type !== "image_data" && part?.type !== "file_data") return part
          const { data: _data, ...reference } = part
          return { ...reference, type: part.type === "file_data" ? "file_ref" : "image_ref" }
        }),
      }
    })
    // Assign stable IDs before persisting. Legacy sessions may contain
    // positional messages; deterministic IDs make recovery/hydration merges
    // safe during the protocol rollout.
    const normalizedMessages = normalizeAgentMessages(persistedMessages)
    session.messages = normalizedMessages as Session["messages"]
    const serializedMessages = JSON.stringify(normalizedMessages)
    const serializedContent = JSON.stringify(content)
    const publishing = JSON.stringify(session.publishing)
    const variables = JSON.stringify(state.data.variables)
    const lessons = session.lessons?.length ? JSON.stringify(session.lessons) : null
    const now = Math.floor(Date.now() / 1000)
    const draftId = session.draftId ?? null

    const turnIndex = session.turnIndex ?? 0

    const continuationExpiresAt = session.agentContinuationExpiresAt ? Math.floor(session.agentContinuationExpiresAt / 1000) : null
    const continuationClaimedUntil = session.agentContinuationClaimedUntil ? Math.floor(session.agentContinuationClaimedUntil / 1000) : null

    const result = await db.prepare(
      `INSERT INTO chat_sessions (id, user_id, draft_id, title, messages, content, publishing, variables, document_revision, document_cloud_version, document_digest, status, updated_at, turn_index, lessons, agent_continuation_token, agent_continuation_reason, agent_continuation_count, agent_continuation_expires_at, agent_continuation_claim_id, agent_continuation_claimed_until, revision)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM chat_session_tombstones WHERE user_id = ? AND session_id = ?
       )
       ON CONFLICT (user_id, id) DO UPDATE SET
         draft_id = COALESCE(excluded.draft_id, chat_sessions.draft_id),
         title = excluded.title,
         messages = excluded.messages,
         content = excluded.content,
         publishing = excluded.publishing,
         variables = excluded.variables,
         document_revision = excluded.document_revision,
         document_cloud_version = excluded.document_cloud_version,
         document_digest = excluded.document_digest,
         status = excluded.status,
         updated_at = excluded.updated_at,
         turn_index = excluded.turn_index,
         lessons = excluded.lessons,
         agent_continuation_token = excluded.agent_continuation_token,
         agent_continuation_reason = excluded.agent_continuation_reason,
         agent_continuation_count = excluded.agent_continuation_count,
         agent_continuation_expires_at = excluded.agent_continuation_expires_at,
         agent_continuation_claim_id = excluded.agent_continuation_claim_id,
         agent_continuation_claimed_until = excluded.agent_continuation_claimed_until,
         revision = chat_sessions.revision + 1
       WHERE chat_sessions.revision = ?`
    ).bind(
      session.id, userId, draftId, session.title,
      serializedMessages, serializedContent, publishing, variables,
      session.documentRevision ?? null,
      session.documentCloudVersion ?? null,
      session.documentDigest ?? null,
      session.status, now, turnIndex, lessons,
      session.agentContinuationToken ?? null,
      session.agentContinuationReason ?? null,
      session.agentContinuationCount ?? 0,
      continuationExpiresAt,
      session.agentContinuationClaimId ?? null,
      continuationClaimedUntil,
      Math.max(1, session.revision ?? 1),
      userId,
      session.id,
      session.revision ?? 0,
    ).run()
    const changes = (result as { meta?: { changes?: number } }).meta?.changes
    if (typeof changes === "number" && changes !== 1) return false
    session.revision = Math.max(1, (session.revision ?? 0) + 1)
    if (session.conversationTitle?.trim() || session.compilationFixCount !== undefined) {
      try {
        await db.prepare(
          "UPDATE chat_sessions SET conversation_title = COALESCE(?, conversation_title), compilation_fix_count = ? WHERE user_id = ? AND id = ?",
        ).bind(session.conversationTitle?.trim() || null, session.compilationFixCount ?? 0, userId, session.id).run()
      } catch (err) {
        // The additive migration can lag the worker during a rolling deploy.
        // The canonical session write already succeeded; retrying this
        // metadata-only update on the next write is safe.
        logger.warn("Failed to persist optional agent session metadata", { sessionId: session.id, error: err })
      }
    }
    return true
  } catch (err) {
    logger.error("Failed to save session", { sessionId: session.id, error: err })
    return false
  }
}

export async function claimContinuation(
  db: D1Database,
  userId: string,
  sessionId: string,
  token: string,
  nowMs = Date.now(),
): Promise<string | null> {
  const claimId = crypto.randomUUID()
  const now = Math.floor(nowMs / 1000)
  const claimedUntil = Math.floor((nowMs + CONTINUATION_CLAIM_LEASE_MS) / 1000)
  const result = await db.prepare(
    `UPDATE chat_sessions
     SET agent_continuation_claim_id = ?, agent_continuation_claimed_until = ?, status = 'active', updated_at = ?
     WHERE user_id = ? AND id = ?
       AND agent_continuation_token = ?
       AND agent_continuation_count < ?
       AND agent_continuation_expires_at > ?
       AND (agent_continuation_claim_id IS NULL OR agent_continuation_claimed_until <= ?)`
  ).bind(
    claimId, claimedUntil, now,
    userId, sessionId, token,
    MAX_AUTO_CONTINUATIONS, now, now,
  ).run()
  return result.meta.changes === 1 ? claimId : null
}

export async function commitContinuationClaim(
  db: D1Database,
  userId: string,
  sessionId: string,
  claimId: string,
): Promise<boolean> {
  const result = await db.prepare(
    `UPDATE chat_sessions
     SET agent_continuation_count = agent_continuation_count + 1, updated_at = ?
     WHERE user_id = ? AND id = ? AND agent_continuation_claim_id = ?`
  ).bind(Math.floor(Date.now() / 1000), userId, sessionId, claimId).run()
  return result.meta.changes === 1
}

export async function releaseContinuationClaim(
  db: D1Database,
  userId: string,
  sessionId: string,
  claimId: string,
): Promise<boolean> {
  const result = await db.prepare(
    `UPDATE chat_sessions
     SET agent_continuation_claim_id = NULL, agent_continuation_claimed_until = NULL, status = 'waiting', updated_at = ?
     WHERE user_id = ? AND id = ? AND agent_continuation_claim_id = ?`
  ).bind(Math.floor(Date.now() / 1000), userId, sessionId, claimId).run()
  return result.meta.changes === 1
}

export async function pruneSessions(db: D1Database, userId: string, userPlan: string): Promise<void> {
  const maxSessions = userPlan === "premium" ? 500 : 30

  const rows = await db.prepare(
    "SELECT id FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT -1 OFFSET ?"
  ).bind(userId, maxSessions).all<{ id: string }>()

  if (!rows.results?.length) return

  const toDelete = rows.results.map(r => r.id)
  for (let i = 0; i < toDelete.length; i += 50) {
    const batch = toDelete.slice(i, i + 50)
    const placeholders = batch.map(() => "?").join(",")
    await db.prepare(
      `DELETE FROM chat_sessions WHERE user_id = ? AND id IN (${placeholders})`
    ).bind(userId, ...batch).run()
  }
}
