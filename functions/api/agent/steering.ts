import type {
  CanonicalAttachment,
  TurnSteer,
} from "../../../src/types/agent-protocol"
import { computeAgentInputHash, isTerminalTurnStatus } from "../../../src/types/agent-protocol"
import { getSessionTurn } from "./turns"
import { isAgentTurnCancellationRequested } from "./turns"
import { mapTurnSteerRow } from "./repositories/row-mappers"
import { createTurnControl, type TurnControl } from "./turn-control"

export { mapTurnSteerRow }

/** Create the worker-facing control port without exposing D1 polling details. */
export function createPersistentTurnControl(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  pollIntervalMs = 350,
): TurnControl {
  return createTurnControl({
    pollIntervalMs,
    source: {
      isCancellationRequested: () => isAgentTurnCancellationRequested(db, userId, turnId),
      claimPendingSteers: () => claimPendingSteers(db, userId, sessionId, turnId),
    },
  })
}

export interface CreateTurnSteerInput {
  userId: string
  sessionId: string
  targetTurnId: string
  clientMessageId: string
  message?: string
  input?: string
  attachments?: CanonicalAttachment[]
}

export type CreateTurnSteerResult =
  | { ok: true; steer: TurnSteer }
  | { ok: false; reason: "turn_not_found" | "turn_already_terminal"; steer?: TurnSteer; input?: string }


export async function createTurnSteer(
  db: D1Database,
  input: CreateTurnSteerInput,
): Promise<CreateTurnSteerResult> {
  const steerText = (input.input ?? input.message ?? "").trim()
  const turn = await getSessionTurn(db, input.userId, input.sessionId, input.targetTurnId)
  if (!turn) {
    return { ok: false, reason: "turn_not_found", input: steerText }
  }

  if (isTerminalTurnStatus(turn.status) || turn.cancelRequested) {
    return { ok: false, reason: "turn_already_terminal", input: steerText }
  }

  // Idempotency by (user_id, session_id, client_message_id)
  const existing = await db.prepare(
    "SELECT * FROM chat_turn_steers_v3 WHERE user_id = ? AND session_id = ? AND client_message_id = ?",
  ).bind(input.userId, input.sessionId, input.clientMessageId).first<Record<string, unknown>>()

  if (existing) {
    return { ok: true, steer: mapTurnSteerRow(existing) }
  }

  const attachments = input.attachments ?? []
  const attachmentsJson = JSON.stringify(attachments)
  const inputHash = await computeAgentInputHash({
    sessionId: input.sessionId,
    targetTurnId: input.targetTurnId,
    message: steerText,
    attachments,
  })

  const id = crypto.randomUUID()

  await db.prepare(
    `INSERT INTO chat_turn_steers_v3 (
       user_id, id, session_id, target_turn_id, client_message_id,
       input, attachments, status, input_hash, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'accepted', ?, unixepoch(), unixepoch())`,
  ).bind(
    input.userId,
    id,
    input.sessionId,
    input.targetTurnId,
    input.clientMessageId,
    steerText,
    attachmentsJson,
    inputHash,
  ).run()

  const created = await db.prepare(
    "SELECT * FROM chat_turn_steers_v3 WHERE user_id = ? AND id = ?",
  ).bind(input.userId, id).first<Record<string, unknown>>()

  return {
    ok: true,
    steer: created ? mapTurnSteerRow(created) : {
      id,
      sessionId: input.sessionId,
      targetTurnId: input.targetTurnId,
      clientMessageId: input.clientMessageId,
      input: steerText,
      attachments,
      status: "accepted",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  }
}

export const DEFAULT_STEER_CLAIM_TIMEOUT_SEC = 30

export async function reclaimExpiredSteerClaims(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  timeoutSec = DEFAULT_STEER_CLAIM_TIMEOUT_SEC,
): Promise<number> {
  const res = await db.prepare(
    `UPDATE chat_turn_steers_v3
     SET status = 'accepted', claimed_at = NULL, updated_at = unixepoch()
     WHERE user_id = ? AND session_id = ? AND target_turn_id = ?
       AND status = 'claimed'
       AND claimed_at IS NOT NULL
       AND claimed_at <= unixepoch() - ?`,
  ).bind(userId, sessionId, turnId, timeoutSec).run()

  return Number(res.meta?.changes ?? 0)
}

export async function hasPendingSteers(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  claimTimeoutSec = DEFAULT_STEER_CLAIM_TIMEOUT_SEC,
): Promise<boolean> {
  await reclaimExpiredSteerClaims(db, userId, sessionId, turnId, claimTimeoutSec)
  const row = await db.prepare(
    `SELECT 1 FROM chat_turn_steers_v3
     WHERE user_id = ? AND session_id = ? AND target_turn_id = ? AND status = 'accepted'
     LIMIT 1`,
  ).bind(userId, sessionId, turnId).first()
  return Boolean(row)
}

export async function claimPendingSteers(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  claimTimeoutSec = DEFAULT_STEER_CLAIM_TIMEOUT_SEC,
): Promise<TurnSteer[]> {
  await reclaimExpiredSteerClaims(db, userId, sessionId, turnId, claimTimeoutSec)

  const rows = await db.prepare(
    `SELECT * FROM chat_turn_steers_v3
     WHERE user_id = ? AND session_id = ? AND target_turn_id = ? AND status = 'accepted'
     ORDER BY created_at ASC`,
  ).bind(userId, sessionId, turnId).all<Record<string, unknown>>()

  const steers = (rows.results || []).map(mapTurnSteerRow)
  if (steers.length === 0) return []

  // Claim each row with a compare-and-set. Selecting first and then issuing a
  // blind batch update lets two stale workers both return the same steer even
  // though only one update actually changed the row.
  const claimed: TurnSteer[] = []
  for (const steer of steers) {
    const row = await db.prepare(
      `UPDATE chat_turn_steers_v3
       SET status = 'claimed', claimed_at = unixepoch(), updated_at = unixepoch()
       WHERE user_id = ? AND session_id = ? AND id = ?
         AND target_turn_id = ? AND status = 'accepted'
       RETURNING *`,
    ).bind(userId, sessionId, steer.id, turnId).first<Record<string, unknown>>()
    if (row) claimed.push(mapTurnSteerRow(row))
  }
  return claimed
}

export async function markSteersApplied(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  steerIds: string[],
): Promise<void> {
  if (steerIds.length === 0) return
  const statements = steerIds.map((id) =>
    db.prepare(
      `UPDATE chat_turn_steers_v3
       SET status = 'applied', applied_at = unixepoch(), updated_at = unixepoch()
       WHERE user_id = ? AND id = ? AND target_turn_id = ?`,
    ).bind(userId, id, turnId),
  )
  await db.batch(statements)
}

/**
 * Persist the visible steering transcript and acknowledge the corresponding
 * claimed rows in one atomic batch. A failed message insert therefore leaves
 * the rows claimed/reclaimable instead of reporting them as applied.
 */
export async function persistClaimedSteersAndMarkApplied(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  steers: TurnSteer[],
): Promise<void> {
  if (steers.length === 0) return

  const statements: D1PreparedStatement[] = []
  for (const steer of steers) {
    statements.push(db.prepare(
      `INSERT INTO chat_messages_v3 (
         user_id, id, session_id, turn_id, sequence, role, display_kind, content, created_at
       )
       SELECT ?, ?, ?, ?,
              (SELECT COALESCE(MAX(sequence), 0) + 1
               FROM chat_messages_v3 WHERE user_id = ? AND session_id = ?),
              'user', 'text', ?, unixepoch()
       WHERE EXISTS (
         SELECT 1 FROM chat_turn_steers_v3
         WHERE user_id = ? AND session_id = ? AND id = ?
           AND target_turn_id = ? AND status = 'claimed'
       )`,
    ).bind(
      userId,
      steer.id,
      sessionId,
      turnId,
      userId,
      sessionId,
      steer.input,
      userId,
      sessionId,
      steer.id,
      turnId,
    ))
  }

  for (const steer of steers) {
    statements.push(db.prepare(
      `UPDATE chat_turn_steers_v3
       SET status = 'applied', applied_at = unixepoch(), updated_at = unixepoch()
       WHERE user_id = ? AND session_id = ? AND id = ?
         AND target_turn_id = ? AND status = 'claimed'`,
    ).bind(userId, sessionId, steer.id, turnId))
  }

  const results = await db.batch(statements)
  const transcriptCount = results
    .slice(0, steers.length)
    .reduce((count, result) => count + Number((result as { meta?: { changes?: number } })?.meta?.changes ?? 0), 0)
  const appliedCount = results
    .slice(steers.length)
    .reduce((count, result) => count + Number((result as { meta?: { changes?: number } })?.meta?.changes ?? 0), 0)
  if (transcriptCount !== steers.length || appliedCount !== steers.length) {
    throw new Error("Claimed steering instructions were not durably applied")
  }
}

export async function getUncommittedSteers(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
): Promise<TurnSteer[]> {
  const rows = await db.prepare(
    `SELECT * FROM chat_turn_steers_v3
     WHERE user_id = ? AND session_id = ? AND target_turn_id = ? AND status IN ('accepted', 'claimed')
     ORDER BY created_at ASC`,
  ).bind(userId, sessionId, turnId).all<Record<string, unknown>>()

  return (rows.results || []).map(mapTurnSteerRow)
}

export async function withdrawUnappliedSteers(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  reason = "Turn ended before steering could be applied",
): Promise<number> {
  const res = await db.prepare(
    `UPDATE chat_turn_steers_v3
     SET status = 'withdrawn', error = ?, updated_at = unixepoch()
     WHERE user_id = ? AND session_id = ? AND target_turn_id = ?
       AND status IN ('accepted', 'claimed')`,
  ).bind(reason, userId, sessionId, turnId).run()

  return Number(res.meta?.changes ?? 0)
}
