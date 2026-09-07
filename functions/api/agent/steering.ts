import type {
  CanonicalAttachment,
  TurnSteer,
  AgentTurnSteerStatus,
} from "../../../src/types/agent-protocol"
import { computeAgentInputHash, isTerminalTurnStatus } from "../../../src/types/agent-protocol"
import { getSessionTurn } from "./turns"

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

export function mapTurnSteerRow(row: Record<string, unknown>): TurnSteer {
  let attachments: CanonicalAttachment[] = []
  if (typeof row.attachments === "string" && row.attachments) {
    try {
      attachments = JSON.parse(row.attachments)
    } catch {}
  } else if (Array.isArray(row.attachments)) {
    attachments = row.attachments as CanonicalAttachment[]
  }

  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    targetTurnId: String(row.target_turn_id),
    clientMessageId: String(row.client_message_id),
    input: String(row.input),
    attachments,
    status: (row.status as AgentTurnSteerStatus) || "accepted",
    ...(typeof row.error === "string" && row.error ? { error: row.error } : {}),
    ...(typeof row.claimed_at === "number" && row.claimed_at ? { claimedAt: Number(row.claimed_at) * 1000 } : {}),
    ...(typeof row.applied_at === "number" && row.applied_at ? { appliedAt: Number(row.applied_at) * 1000 } : {}),
    createdAt: Number(row.created_at ?? 0) * 1000,
    updatedAt: Number(row.updated_at ?? 0) * 1000,
  }
}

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

  const statements: D1PreparedStatement[] = steers.map((s) =>
    db.prepare(
      `UPDATE chat_turn_steers_v3
       SET status = 'claimed', claimed_at = unixepoch(), updated_at = unixepoch()
       WHERE user_id = ? AND id = ? AND status = 'accepted'`,
    ).bind(userId, s.id),
  )

  await db.batch(statements)
  return steers.map((s) => ({ ...s, status: "claimed" as const, claimedAt: Date.now() }))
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

