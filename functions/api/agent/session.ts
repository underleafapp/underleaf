import { type Session, computeBlocksVersion } from "./types"
import { CONTINUATION_CLAIM_LEASE_MS, CONTINUATION_TOKEN_TTL_MS, MAX_AUTO_CONTINUATIONS, MAX_MESSAGES, MAX_SESSION_BLOCKS } from "./constants"
import { repairToolCallOrdering } from "./messages"
import type { Logger } from "../utils/logger"

export async function loadSession(
  db: D1Database,
  userId: string,
  sessionId: string,
  body: { blocks?: unknown[]; title?: string; pdfOptions?: Record<string, unknown>; blockDefaults?: Record<string, Record<string, unknown>>; draftId?: string; message?: string },
  extractCleanTitle: (msg?: string) => string,
): Promise<Session | null> {
  const row = await db.prepare(
    "SELECT * FROM chat_sessions WHERE user_id = ? AND id = ?"
  ).bind(userId, sessionId).first<any>()

  if (!row) return null

  let savedBlocks: unknown[]
  try {
    savedBlocks = JSON.parse(row.blocks)
  } catch {
    savedBlocks = []
  }
  let messages: any[]
  try {
    messages = JSON.parse(row.messages)
  } catch {
    messages = []
  }
  let pdfOptions: Record<string, unknown>
  try {
    pdfOptions = JSON.parse(row.pdf_options)
  } catch {
    pdfOptions = {}
  }
  let blockDefaults: Record<string, Record<string, unknown>> | undefined
  try {
    blockDefaults = row.block_defaults ? JSON.parse(row.block_defaults) : undefined
  } catch {
    blockDefaults = undefined
  }
  let lessons: string[] | undefined
  try {
    lessons = row.lessons ? JSON.parse(row.lessons) : undefined
  } catch {
    lessons = undefined
  }

  const session: Session = {
    id: row.id,
    draftId: row.draft_id ?? undefined,
    messages,
    blocks: savedBlocks,
    blocksVersion: computeBlocksVersion(savedBlocks),
    title: typeof row.title === "string" ? row.title : "Untitled Chat",
    pdfOptions,
    blockDefaults,
    status: row.status,
    updatedAt: row.updated_at * 1000,
    compilationFixCount: 0,
    turnIndex: row.turn_index ?? 0,
    lessons,
    agentContinuationToken: row.agent_continuation_token ?? null,
    agentContinuationReason: row.agent_continuation_reason ?? null,
    agentContinuationCount: row.agent_continuation_count ?? 0,
    agentContinuationExpiresAt: row.agent_continuation_expires_at ? row.agent_continuation_expires_at * 1000 : null,
    agentContinuationClaimId: row.agent_continuation_claim_id ?? null,
    agentContinuationClaimedUntil: row.agent_continuation_claimed_until ? row.agent_continuation_claimed_until * 1000 : null,
  }

  if (body.draftId && !session.draftId) {
    session.draftId = body.draftId
  }

  if (!body.message?.startsWith("SYSTEM")) {
    // Detect stale blocks from client — if client sends blocks that match a different version
    if (body.blocks !== undefined) {
      const clientVersion = computeBlocksVersion(body.blocks)
      if (clientVersion !== session.blocksVersion && session.messages.length > 1) {
        // Client has stale blocks — use server version and note the conflict
        session.messages.push({
          role: "user",
          content: "SYSTEM: Note — your local draft was slightly out of sync with the server. Using the most recent version. No data was lost.",
        })
      } else {
        session.blocks = body.blocks
        session.blocksVersion = computeBlocksVersion(body.blocks)
      }
    }
    if (!session.title || session.title === "Untitled Document") {
      session.title = extractCleanTitle(body.message)
    }
    if (body.pdfOptions !== undefined) session.pdfOptions = body.pdfOptions
    if (body.blockDefaults !== undefined) session.blockDefaults = body.blockDefaults
  }

  return session
}

export function createSession(
  body: { blocks?: unknown[]; title?: string; pdfOptions?: Record<string, unknown>; blockDefaults?: Record<string, Record<string, unknown>>; draftId?: string },
  extractCleanTitle: (msg?: string) => string,
): Session {
  const blocks = body.blocks ?? []
  const title = extractCleanTitle(body.title || (blocks.length > 0 ? "Document" : "New Chat"))
  return {
    id: crypto.randomUUID(),
    draftId: body.draftId,
    messages: [],
    blocks,
    blocksVersion: computeBlocksVersion(blocks),
    title,
    pdfOptions: body.pdfOptions ?? {},
    blockDefaults: body.blockDefaults,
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
    // Defense in depth: never persist more messages/blocks than the caps allow,
    // even if a code path forgot to trim before saving. The front slice can cut
    // into the middle of a tool-call group, so repair the ordering afterwards.
    const messages = session.messages.length > MAX_MESSAGES
      ? repairToolCallOrdering(session.messages.slice(-MAX_MESSAGES))
      : session.messages
    const blocks = session.blocks.length > MAX_SESSION_BLOCKS
      ? session.blocks.slice(0, MAX_SESSION_BLOCKS)
      : session.blocks

    // Image bytes are hydrated only for the active model request. Persist the
    // owner-scoped upload reference, never the potentially large data URL.
    const persistedMessages = messages.map((message) => {
      if (!Array.isArray(message.content)) return message
      return {
        ...message,
        content: message.content.map((part) => {
          if (part?.type !== "image_data") return part
          const { data: _data, ...reference } = part
          return { ...reference, type: "image_ref" }
        }),
      }
    })
    const serializedMessages = JSON.stringify(persistedMessages)
    const serializedBlocks = JSON.stringify(blocks)
    const pdfOptions = JSON.stringify(session.pdfOptions)
    const blockDefaults = session.blockDefaults ? JSON.stringify(session.blockDefaults) : null
    const lessons = session.lessons?.length ? JSON.stringify(session.lessons) : null
    const now = Math.floor(Date.now() / 1000)
    const draftId = session.draftId ?? null

    const turnIndex = session.turnIndex ?? 0

    const continuationExpiresAt = session.agentContinuationExpiresAt ? Math.floor(session.agentContinuationExpiresAt / 1000) : null
    const continuationClaimedUntil = session.agentContinuationClaimedUntil ? Math.floor(session.agentContinuationClaimedUntil / 1000) : null

    await db.prepare(
      `INSERT INTO chat_sessions (id, user_id, draft_id, title, messages, blocks, pdf_options, block_defaults, status, updated_at, turn_index, lessons, agent_continuation_token, agent_continuation_reason, agent_continuation_count, agent_continuation_expires_at, agent_continuation_claim_id, agent_continuation_claimed_until)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, id) DO UPDATE SET
         draft_id = COALESCE(excluded.draft_id, chat_sessions.draft_id),
         title = excluded.title,
         messages = excluded.messages,
         blocks = excluded.blocks,
         pdf_options = excluded.pdf_options,
         block_defaults = excluded.block_defaults,
         status = excluded.status,
         updated_at = excluded.updated_at,
         turn_index = excluded.turn_index,
         lessons = excluded.lessons,
         agent_continuation_token = excluded.agent_continuation_token,
         agent_continuation_reason = excluded.agent_continuation_reason,
         agent_continuation_count = excluded.agent_continuation_count,
         agent_continuation_expires_at = excluded.agent_continuation_expires_at,
         agent_continuation_claim_id = excluded.agent_continuation_claim_id,
         agent_continuation_claimed_until = excluded.agent_continuation_claimed_until`
    ).bind(
      session.id, userId, draftId, session.title,
      serializedMessages, serializedBlocks, pdfOptions, blockDefaults, session.status, now, turnIndex, lessons,
      session.agentContinuationToken ?? null,
      session.agentContinuationReason ?? null,
      session.agentContinuationCount ?? 0,
      continuationExpiresAt,
      session.agentContinuationClaimId ?? null,
      continuationClaimedUntil,
    ).run()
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
     WHERE user_id = ? AND id = ? AND agent_continuation_claim_id = ? AND agent_continuation_count < ?`
  ).bind(Math.floor(Date.now() / 1000), userId, sessionId, claimId, MAX_AUTO_CONTINUATIONS).run()
  return result.meta.changes === 1
}

export async function pruneSessions(db: D1Database, userId: string, userPlan: string): Promise<void> {
  const maxSessions = userPlan === "premium" ? 500 : 30

  const rows = await db.prepare(
    "SELECT id FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?"
  ).bind(userId, maxSessions + 1).all<any>()

  if (rows.results.length <= maxSessions) return

  const toDelete = rows.results.slice(maxSessions).map(r => r.id)
  if (toDelete.length > 0) {
    const placeholders = toDelete.map(() => "?").join(",")
    await db.prepare(
      `DELETE FROM chat_sessions WHERE user_id = ? AND id IN (${placeholders})`
    ).bind(userId, ...toDelete).run()
  }
}
