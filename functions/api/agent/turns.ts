import {
  agentTurnStatusSchema,
  type AgentTurnStatus,
} from "../../../src/types/agent-protocol"

const DEFAULT_LEASE_MS = 4 * 60 * 1000

export interface AgentTurnRecordV3 {
  userId: string
  turnId: string
  sessionId: string
  draftId: string
  status: AgentTurnStatus
  inputHash: string
  baseDraftVersion: number
  baseDraftDigest: string
  r2CheckpointKey?: string
  checkpointVersion?: number
  checkpointDigest?: string
  leaseId?: string
  leaseExpiresAt?: number
  resumeToken?: string
  resumeKind?: "answer" | "compile_result" | "continue"
  resumePayload?: Record<string, unknown>
  lastEventId: number
  cancelRequested: boolean
  cancelRequestedAt?: number
  errorCode?: string
  errorMessage?: string
  acknowledgedAt?: number
  sourceQueueId?: string
  modelPreference?: string
  reasoningEffort?: string
  userPrompt?: string
  attachments?: string
  createdAt: number
  updatedAt: number
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

export function mapAgentTurnRowV3(row: Record<string, unknown>): AgentTurnRecordV3 {
  const rawStatus = agentTurnStatusSchema.safeParse(row.status)
  const status: AgentTurnStatus = rawStatus.success ? rawStatus.data : "failed"
  const resumeKindRaw = row.resume_kind
  const resumeKind = (resumeKindRaw === "answer" || resumeKindRaw === "compile_result" || resumeKindRaw === "continue")
    ? resumeKindRaw
    : undefined

  let resumePayload: Record<string, unknown> | undefined
  if (typeof row.resume_payload === "string" && row.resume_payload) {
    try {
      resumePayload = JSON.parse(row.resume_payload)
    } catch {}
  }

  return {
    userId: String(row.user_id),
    turnId: String(row.turn_id),
    sessionId: String(row.session_id),
    draftId: String(row.draft_id),
    status,
    inputHash: String(row.input_hash ?? ""),
    baseDraftVersion: Number(row.base_draft_version ?? 0),
    baseDraftDigest: String(row.base_draft_digest ?? ""),
    ...(optionalString(row.r2_checkpoint_key) ? { r2CheckpointKey: String(row.r2_checkpoint_key) } : {}),
    ...(optionalNumber(row.checkpoint_version) !== undefined ? { checkpointVersion: Number(row.checkpoint_version) } : {}),
    ...(optionalString(row.checkpoint_digest) ? { checkpointDigest: String(row.checkpoint_digest) } : {}),
    ...(optionalString(row.lease_id) ? { leaseId: String(row.lease_id) } : {}),
    ...(optionalNumber(row.lease_expires_at) !== undefined ? { leaseExpiresAt: Number(row.lease_expires_at) * 1000 } : {}),
    ...(optionalString(row.resume_token) ? { resumeToken: String(row.resume_token) } : {}),
    ...(resumeKind ? { resumeKind } : {}),
    ...(resumePayload ? { resumePayload } : {}),
    lastEventId: typeof row.last_event_id === "number" ? Number(row.last_event_id) : 0,
    cancelRequested: row.cancel_requested === 1 || row.cancel_requested === true,
    ...(optionalNumber(row.cancel_requested_at) !== undefined ? { cancelRequestedAt: Number(row.cancel_requested_at) * 1000 } : {}),
    ...(optionalString(row.error_code) ? { errorCode: String(row.error_code) } : {}),
    ...(optionalString(row.error_message) ? { errorMessage: String(row.error_message) } : {}),
    ...(optionalNumber(row.acknowledged_at) !== undefined ? { acknowledgedAt: Number(row.acknowledged_at) * 1000 } : {}),
    ...(optionalString(row.source_queue_id) ? { sourceQueueId: String(row.source_queue_id) } : {}),
    ...(optionalString(row.model_preference) ? { modelPreference: String(row.model_preference) } : {}),
    ...(optionalString(row.reasoning_effort) ? { reasoningEffort: String(row.reasoning_effort) } : {}),
    ...(optionalString(row.user_prompt) ? { userPrompt: String(row.user_prompt) } : {}),
    ...(optionalString(row.attachments) ? { attachments: String(row.attachments) } : {}),
    createdAt: (optionalNumber(row.created_at) ?? 0) * 1000,
    updatedAt: (optionalNumber(row.updated_at) ?? 0) * 1000,
  }
}

export async function getAgentTurn(
  db: D1Database,
  userId: string,
  turnId: string,
): Promise<AgentTurnRecordV3 | null> {
  const row = await db.prepare(
    "SELECT * FROM chat_turns_v3 WHERE user_id = ? AND turn_id = ?",
  ).bind(userId, turnId).first<Record<string, unknown>>()
  return row ? mapAgentTurnRowV3(row) : null
}

export async function getSessionTurn(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
): Promise<AgentTurnRecordV3 | null> {
  const row = await db.prepare(
    "SELECT * FROM chat_turns_v3 WHERE user_id = ? AND session_id = ? AND turn_id = ?",
  ).bind(userId, sessionId, turnId).first<Record<string, unknown>>()
  return row ? mapAgentTurnRowV3(row) : null
}

export async function getActiveSessionTurn(
  db: D1Database,
  userId: string,
  sessionId: string,
): Promise<AgentTurnRecordV3 | null> {
  const row = await db.prepare(
    `SELECT * FROM chat_turns_v3
     WHERE user_id = ? AND session_id = ?
       AND (status IN ('queued', 'running', 'waiting_user', 'waiting_compile', 'waiting_continue')
         OR (status = 'completed' AND acknowledged_at IS NULL))
     ORDER BY updated_at DESC LIMIT 1`,
  ).bind(userId, sessionId).first<Record<string, unknown>>()
  return row ? mapAgentTurnRowV3(row) : null
}

export interface StartAgentTurnInput {
  userId: string
  turnId: string
  sessionId: string
  draftId: string
  inputHash: string
  baseDraftVersion: number
  baseDraftDigest: string
  conversationTitle?: string
  sourceQueueId?: string
  modelPreference?: string
  reasoningEffort?: string
  userPrompt?: string
  attachments?: string
  initialUserMessage?: {
    id: string
    content: string
  }
}

export type StartAgentTurnResult =
  | { ok: true; created: boolean; turn: AgentTurnRecordV3 }
  | { ok: false; reason: "idempotency_mismatch" | "session_busy" | "session_draft_mismatch"; turn?: AgentTurnRecordV3 }

export async function startAgentTurn(
  db: D1Database,
  input: StartAgentTurnInput,
): Promise<StartAgentTurnResult> {
  const existing = await getAgentTurn(db, input.userId, input.turnId)
  if (existing) {
    if (existing.inputHash === input.inputHash) {
      return { ok: true, created: false, turn: existing }
    }
    return { ok: false, reason: "idempotency_mismatch", turn: existing }
  }

  // Prevent silent session rebinding across different draft IDs
  const existingSession = await db.prepare(
    "SELECT draft_id FROM chat_sessions_v3 WHERE user_id = ? AND id = ?",
  ).bind(input.userId, input.sessionId).first<{ draft_id?: string }>()

  if (existingSession?.draft_id && existingSession.draft_id !== input.draftId) {
    return { ok: false, reason: "session_draft_mismatch" }
  }

  const activeTurn = await getActiveSessionTurn(db, input.userId, input.sessionId)
  if (activeTurn) {
    return { ok: false, reason: "session_busy", turn: activeTurn }
  }

  const conversationTitle = input.conversationTitle?.trim() || "New Chat"

  try {
    const statements: D1PreparedStatement[] = [
      // 1. Ensure session row exists and track active turn without modifying draft_id on existing sessions
      db.prepare(
        `INSERT INTO chat_sessions_v3 (user_id, id, draft_id, conversation_title, active_turn_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, unixepoch(), unixepoch())
         ON CONFLICT (user_id, id) DO UPDATE SET
           active_turn_id = excluded.active_turn_id,
           updated_at = unixepoch()`,
      ).bind(input.userId, input.sessionId, input.draftId, conversationTitle, input.turnId),

      // 2. Insert new queued turn
      db.prepare(
        `INSERT INTO chat_turns_v3 (
           user_id, turn_id, session_id, draft_id, status, input_hash,
           base_draft_version, base_draft_digest, source_queue_id,
           model_preference, reasoning_effort, user_prompt, attachments,
           last_event_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, 0, unixepoch(), unixepoch())`,
      ).bind(
        input.userId,
        input.turnId,
        input.sessionId,
        input.draftId,
        input.inputHash,
        input.baseDraftVersion,
        input.baseDraftDigest,
        input.sourceQueueId ?? null,
        input.modelPreference ?? null,
        input.reasoningEffort ?? null,
        input.userPrompt ?? null,
        input.attachments ?? null,
      ),
    ]

    // 3. Insert initial user message atomically in the same batch if provided
    if (input.initialUserMessage) {
      statements.push(
        db.prepare(
          `INSERT INTO chat_messages_v3 (user_id, id, session_id, turn_id, sequence, role, display_kind, content, created_at)
           VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(sequence), 0) + 1 FROM chat_messages_v3 WHERE user_id = ? AND session_id = ?), 'user', 'text', ?, unixepoch())`,
        ).bind(
          input.userId,
          input.initialUserMessage.id,
          input.sessionId,
          input.turnId,
          input.userId,
          input.sessionId,
          input.initialUserMessage.content,
        ),
      )
    }

    await db.batch(statements)

    const created = await getAgentTurn(db, input.userId, input.turnId)
    if (!created) {
      return { ok: false, reason: "session_busy" }
    }
    return { ok: true, created: true, turn: created }
  } catch (error) {
    const errorStr = String(error)
    if (errorStr.includes("UNIQUE constraint failed") || errorStr.includes("idx_chat_turns_v3_one_active_session")) {
      const active = await getActiveSessionTurn(db, input.userId, input.sessionId)
      return { ok: false, reason: "session_busy", ...(active ? { turn: active } : {}) }
    }
    throw error
  }
}

export interface AcquireTurnResult {
  ok: boolean
  turn?: AgentTurnRecordV3
  leaseId?: string
  reason?: "not_found" | "busy" | "terminal" | "cancelled"
}

export async function acquireAgentTurnLease(
  db: D1Database,
  userId: string,
  turnId: string,
  leaseMs = DEFAULT_LEASE_MS,
): Promise<AcquireTurnResult> {
  const current = await getAgentTurn(db, userId, turnId)
  if (!current) return { ok: false, reason: "not_found" }
  if (current.status === "cancelled" || current.cancelRequested) {
    return { ok: false, reason: "cancelled", turn: current }
  }
  if (current.status === "completed" || current.status === "failed") {
    return { ok: false, reason: "terminal", turn: current }
  }

  const nowSec = Math.floor(Date.now() / 1000)
  const expiresSec = Math.floor((Date.now() + leaseMs) / 1000)
  const leaseId = crypto.randomUUID()

  const updated = await db.prepare(
    `UPDATE chat_turns_v3
     SET status = 'running',
         lease_id = ?,
         lease_expires_at = ?,
         updated_at = unixepoch()
     WHERE user_id = ?
       AND turn_id = ?
       AND (
         status = 'queued'
         OR (status = 'running' AND (lease_expires_at IS NULL OR lease_expires_at <= ?))
       )
     RETURNING *`,
  ).bind(leaseId, expiresSec, userId, turnId, nowSec).first<Record<string, unknown>>()

  if (!updated) {
    const refreshed = await getAgentTurn(db, userId, turnId)
    return { ok: false, reason: "busy", turn: refreshed ?? undefined }
  }

  return { ok: true, turn: mapAgentTurnRowV3(updated), leaseId }
}

export async function renewAgentTurnLease(
  db: D1Database,
  userId: string,
  turnId: string,
  leaseId: string,
  leaseMs = DEFAULT_LEASE_MS,
): Promise<boolean> {
  const expiresSec = Math.floor((Date.now() + leaseMs) / 1000)
  const res = await db.prepare(
    `UPDATE chat_turns_v3
     SET lease_expires_at = ?,
         updated_at = unixepoch()
     WHERE user_id = ?
       AND turn_id = ?
       AND lease_id = ?
       AND status = 'running'
       AND cancel_requested = 0`,
  ).bind(expiresSec, userId, turnId, leaseId).run()

  const changes = (res as { meta?: { changes?: number } } | undefined)?.meta?.changes
  return (changes ?? 0) === 1
}

export interface SetTurnWaitingInput {
  userId: string
  sessionId: string
  turnId: string
  leaseId: string
  status: "waiting_user" | "waiting_compile" | "waiting_continue"
  resumeToken: string
  resumeKind: "answer" | "compile_result" | "continue"
  resumePayload?: Record<string, unknown>
  lastEventId?: number
  r2CheckpointKey?: string
  checkpointVersion?: number
  checkpointDigest?: string
}

export async function setAgentTurnWaiting(
  db: D1Database,
  input: SetTurnWaitingInput,
): Promise<boolean> {
  const resumePayloadStr = input.resumePayload ? JSON.stringify(input.resumePayload) : null
  const res = await db.prepare(
    `UPDATE chat_turns_v3
     SET status = ?,
         lease_id = NULL,
         lease_expires_at = NULL,
         resume_token = ?,
         resume_kind = ?,
         resume_payload = ?,
         last_event_id = COALESCE(?, last_event_id),
         r2_checkpoint_key = COALESCE(?, r2_checkpoint_key),
         checkpoint_version = COALESCE(?, checkpoint_version),
         checkpoint_digest = COALESCE(?, checkpoint_digest),
         updated_at = unixepoch()
     WHERE user_id = ?
       AND session_id = ?
       AND turn_id = ?
       AND status = 'running'
       AND cancel_requested = 0
       AND lease_id = ?`,
  ).bind(
    input.status,
    input.resumeToken,
    input.resumeKind,
    resumePayloadStr,
    input.lastEventId ?? null,
    input.r2CheckpointKey ?? null,
    input.checkpointVersion ?? null,
    input.checkpointDigest ?? null,
    input.userId,
    input.sessionId,
    input.turnId,
    input.leaseId,
  ).run()

  const changes = (res as { meta?: { changes?: number } } | undefined)?.meta?.changes
  return (changes ?? 0) === 1
}

export interface ResumeAgentTurnInput {
  userId: string
  sessionId: string
  turnId: string
  resumeToken: string
  resumeKind: "answer" | "compile_result" | "continue"
}

export type ResumeAgentTurnResult =
  | { ok: true; turn: AgentTurnRecordV3 }
  | { ok: false; reason: "not_found" | "token_mismatch" | "invalid_state" }

export async function resumeAgentTurn(
  db: D1Database,
  input: ResumeAgentTurnInput,
): Promise<ResumeAgentTurnResult> {
  const turn = await getSessionTurn(db, input.userId, input.sessionId, input.turnId)
  if (!turn) return { ok: false, reason: "not_found" }

  const expectedStatus = input.resumeKind === "answer"
    ? "waiting_user"
    : input.resumeKind === "compile_result"
      ? "waiting_compile"
      : "waiting_continue"

  if (turn.status !== expectedStatus) {
    return { ok: false, reason: "invalid_state" }
  }

  if (!turn.resumeToken || turn.resumeToken !== input.resumeToken) {
    return { ok: false, reason: "token_mismatch" }
  }

  const updated = await db.prepare(
    `UPDATE chat_turns_v3
     SET status = 'queued',
         resume_token = NULL,
         resume_kind = NULL,
         resume_payload = NULL,
         updated_at = unixepoch()
     WHERE user_id = ?
       AND turn_id = ?
       AND session_id = ?
       AND resume_token = ?
       AND status = ?
     RETURNING *`,
  ).bind(input.userId, input.turnId, input.sessionId, input.resumeToken, expectedStatus).first<Record<string, unknown>>()

  if (!updated) {
    return { ok: false, reason: "token_mismatch" }
  }

  return { ok: true, turn: mapAgentTurnRowV3(updated) }
}

export interface FinishAgentTurnInput {
  userId: string
  sessionId: string
  turnId: string
  leaseId?: string
  status: "completed" | "failed" | "cancelled"
  lastEventId?: number
  r2CheckpointKey?: string
  checkpointVersion?: number
  checkpointDigest?: string
  errorCode?: string
  errorMessage?: string
  finalAssistantMessage?: {
    id: string
    displayKind: "text" | "activity" | "question" | "warning" | "error"
    content: string | unknown
  }
  providerContextRef?: string
}

export async function finishAgentTurn(
  db: D1Database,
  input: FinishAgentTurnInput,
): Promise<boolean> {
  // Keep a terminal commit marker on the row until every dependent write in
  // this batch has run. D1 batches are atomic, but a zero-row CAS does not
  // abort later statements, so those statements must also be gated by the
  // marker written by the successful CAS.
  const terminalCommitId = input.leaseId ?? crypto.randomUUID()
  const statements: D1PreparedStatement[] = []

  // 1. A worker may finish only the running row whose lease it owns. The only
  // lease-less terminal transition supported here is compensation of a queued
  // turn that never launched (for example, a rejected budget reservation).
  statements.push(
    db.prepare(
      `UPDATE chat_turns_v3
       SET status = ?,
           lease_id = ?,
           lease_expires_at = NULL,
           last_event_id = COALESCE(?, last_event_id),
           r2_checkpoint_key = COALESCE(?, r2_checkpoint_key),
           checkpoint_version = COALESCE(?, checkpoint_version),
           checkpoint_digest = COALESCE(?, checkpoint_digest),
           error_code = ?,
           error_message = ?,
           updated_at = unixepoch()
        WHERE user_id = ?
          AND session_id = ?
          AND turn_id = ?
          AND (
            (? IS NOT NULL AND status = 'running' AND lease_id = ?)
            OR
            (? IS NULL AND status = 'queued' AND lease_id IS NULL)
          )
          AND (
            ? != 'completed'
            OR
            (cancel_requested = 0 AND NOT EXISTS (
              SELECT 1 FROM chat_turn_steers_v3
              WHERE user_id = ? AND session_id = ? AND target_turn_id = ? AND status = 'accepted'
            ))
          )`,
    ).bind(
      input.status,
      terminalCommitId,
      input.lastEventId ?? null,
      input.r2CheckpointKey ?? null,
      input.checkpointVersion ?? null,
      input.checkpointDigest ?? null,
      input.errorCode ?? null,
      input.errorMessage ?? null,
      input.userId,
      input.sessionId,
      input.turnId,
      input.leaseId ?? null,
      input.leaseId ?? null,
      input.leaseId ?? null,
      input.status,
      input.userId,
      input.sessionId,
      input.turnId,
    ),
  )

  // 2. Insert final assistant message in same atomic transaction if provided
  if (input.finalAssistantMessage) {
    const contentStr = typeof input.finalAssistantMessage.content === "string"
      ? input.finalAssistantMessage.content
      : JSON.stringify(input.finalAssistantMessage.content)

    statements.push(
      db.prepare(
        `INSERT INTO chat_messages_v3 (user_id, id, session_id, turn_id, sequence, role, display_kind, content, created_at)
         SELECT ?, ?, ?, ?,
                (SELECT COALESCE(MAX(sequence), 0) + 1 FROM chat_messages_v3 WHERE user_id = ? AND session_id = ?),
                'assistant', ?, ?, unixepoch()
         WHERE EXISTS (
           SELECT 1 FROM chat_turns_v3
           WHERE user_id = ? AND session_id = ? AND turn_id = ?
             AND status = ? AND lease_id = ?
         )`,
      ).bind(
        input.userId,
        input.finalAssistantMessage.id,
        input.sessionId,
        input.turnId,
        input.userId,
        input.sessionId,
        input.finalAssistantMessage.displayKind,
        contentStr,
        input.userId,
        input.sessionId,
        input.turnId,
        input.status,
        terminalCommitId,
      ),
    )
  }

  // 3. Clear session active_turn_id and optionally promote provider_context_ref
  if (input.providerContextRef) {
    statements.push(
      db.prepare(
        `UPDATE chat_sessions_v3
         SET active_turn_id = NULL,
             provider_context_ref = ?,
             updated_at = unixepoch()
         WHERE user_id = ? AND id = ? AND active_turn_id = ?
           AND EXISTS (
             SELECT 1 FROM chat_turns_v3
             WHERE user_id = ? AND session_id = ? AND turn_id = ?
               AND status = ? AND lease_id = ?
           )`,
      ).bind(
        input.providerContextRef,
        input.userId,
        input.sessionId,
        input.turnId,
        input.userId,
        input.sessionId,
        input.turnId,
        input.status,
        terminalCommitId,
      ),
    )
  } else {
    statements.push(
      db.prepare(
        `UPDATE chat_sessions_v3
         SET active_turn_id = NULL,
             updated_at = unixepoch()
         WHERE user_id = ? AND id = ? AND active_turn_id = ?
           AND EXISTS (
             SELECT 1 FROM chat_turns_v3
             WHERE user_id = ? AND session_id = ? AND turn_id = ?
               AND status = ? AND lease_id = ?
           )`,
      ).bind(
        input.userId,
        input.sessionId,
        input.turnId,
        input.userId,
        input.sessionId,
        input.turnId,
        input.status,
        terminalCommitId,
      ),
    )
  }

  // 4. Clear the marker only for the worker/compensation that won the CAS.
  statements.push(
    db.prepare(
      `UPDATE chat_turns_v3
       SET lease_id = NULL
       WHERE user_id = ? AND session_id = ? AND turn_id = ?
         AND status = ? AND lease_id = ?`,
    ).bind(input.userId, input.sessionId, input.turnId, input.status, terminalCommitId),
  )

  const batchResults = await db.batch(statements)
  const turnChanges = (batchResults[0] as { meta?: { changes?: number } } | undefined)?.meta?.changes
  return (turnChanges ?? 0) === 1
}

export async function requestAgentTurnCancellation(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
): Promise<AgentTurnRecordV3 | null> {
  const current = await getSessionTurn(db, userId, sessionId, turnId)
  if (!current) return null
  if (current.status === "completed" || current.status === "failed" || current.status === "cancelled") {
    return current
  }

  // No worker exists to observe cancel_requested while a turn is queued or
  // waiting. Finalize those states directly and release the session slot in one
  // batch. If a queued turn races into running, the guarded update changes zero
  // rows and the running-worker path below records the request instead.
  if (current.status !== "running") {
    const results = await db.batch([
      db.prepare(
        `UPDATE chat_turns_v3
         SET status = 'cancelled',
             cancel_requested = 1,
             cancel_requested_at = unixepoch(),
             resume_token = NULL,
             resume_kind = NULL,
             resume_payload = NULL,
             lease_id = NULL,
             lease_expires_at = NULL,
             updated_at = unixepoch()
         WHERE user_id = ? AND session_id = ? AND turn_id = ?
           AND status IN ('queued', 'waiting_user', 'waiting_compile', 'waiting_continue')`,
      ).bind(userId, sessionId, turnId),
      db.prepare(
        `UPDATE chat_sessions_v3
         SET active_turn_id = NULL, updated_at = unixepoch()
         WHERE user_id = ? AND id = ? AND active_turn_id = ?
           AND EXISTS (
             SELECT 1 FROM chat_turns_v3
             WHERE user_id = ? AND session_id = ? AND turn_id = ?
               AND status = 'cancelled'
           )`,
      ).bind(userId, sessionId, turnId, userId, sessionId, turnId),
    ])
    const changes = (results[0] as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0
    if (changes === 1) return await getSessionTurn(db, userId, sessionId, turnId)
  }

  const updated = await db.prepare(
    `UPDATE chat_turns_v3
     SET cancel_requested = 1,
         cancel_requested_at = unixepoch(),
         updated_at = unixepoch()
     WHERE user_id = ? AND session_id = ? AND turn_id = ?
     RETURNING *`,
  ).bind(userId, sessionId, turnId).first<Record<string, unknown>>()

  return updated ? mapAgentTurnRowV3(updated) : current
}

export async function isAgentTurnCancellationRequested(
  db: D1Database,
  userId: string,
  turnId: string,
): Promise<boolean> {
  const row = await db.prepare(
    "SELECT cancel_requested FROM chat_turns_v3 WHERE user_id = ? AND turn_id = ?",
  ).bind(userId, turnId).first<{ cancel_requested?: number }>()
  return row?.cancel_requested === 1
}

export async function acknowledgeAgentTurn(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
): Promise<boolean> {
  const res = await db.prepare(
    `UPDATE chat_turns_v3
     SET acknowledged_at = COALESCE(acknowledged_at, unixepoch()),
         updated_at = CASE WHEN acknowledged_at IS NULL THEN unixepoch() ELSE updated_at END
     WHERE user_id = ? AND session_id = ? AND turn_id = ?
       AND status = 'completed'
       AND acknowledged_at IS NULL`,
  ).bind(userId, sessionId, turnId).run()

  const changes = (res as { meta?: { changes?: number } } | undefined)?.meta?.changes
  if ((changes ?? 0) === 1) return true

  // Acknowledgement is intentionally idempotent. A retry after the first
  // successful write matches no rows because acknowledged_at is no longer
  // NULL, so confirm the terminal state before reporting failure. This also
  // handles a concurrent acknowledgement that won the update race.
  const current = await db.prepare(
    `SELECT status, acknowledged_at
     FROM chat_turns_v3
     WHERE user_id = ? AND session_id = ? AND turn_id = ?`,
  ).bind(userId, sessionId, turnId).first<{ status?: unknown; acknowledged_at?: unknown }>()
  return current?.status === "completed" && current.acknowledged_at !== null && current.acknowledged_at !== undefined
}

export async function recoverStaleAgentTurn(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  nowMs = Date.now(),
): Promise<boolean> {
  const nowSec = Math.floor(nowMs / 1000)
  const res = await db.prepare(
    `UPDATE chat_turns_v3
     SET status = 'failed',
         error_code = 'TURN_LEASE_EXPIRED',
         error_message = 'The agent turn lease expired without completion.',
         lease_id = NULL,
         lease_expires_at = NULL,
         updated_at = unixepoch()
     WHERE user_id = ?
       AND session_id = ?
       AND turn_id = ?
       AND status = 'running'
       AND lease_expires_at IS NOT NULL
       AND lease_expires_at <= ?`,
  ).bind(userId, sessionId, turnId, nowSec).run()

  const changes = (res as { meta?: { changes?: number } } | undefined)?.meta?.changes
  if ((changes ?? 0) > 0) {
    await db.prepare(
      "UPDATE chat_sessions_v3 SET active_turn_id = NULL, updated_at = unixepoch() WHERE user_id = ? AND id = ? AND active_turn_id = ?",
    ).bind(userId, sessionId, turnId).run()
    return true
  }
  return false
}
