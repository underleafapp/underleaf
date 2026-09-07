import type {
  CanonicalAttachment,
  QueuedSubmission,
  AgentQueuedSubmissionStatus,
} from "../../../src/types/agent-protocol"
import { computeAgentInputHash } from "../../../src/types/agent-protocol"
import { getActiveSessionTurn, getAgentTurn, type AgentTurnRecordV3, mapAgentTurnRowV3 } from "./turns"

export interface EnqueueSubmissionInput {
  userId: string
  sessionId: string
  clientMessageId: string
  message: string
  attachments?: CanonicalAttachment[]
  modelPreference?: string
  reasoningEffort?: string
}

export interface UpdateQueuedSubmissionInput {
  userId: string
  sessionId: string
  submissionId: string
  message?: string
  attachments?: CanonicalAttachment[]
  modelPreference?: string
  reasoningEffort?: string
}

export interface ReorderQueueInput {
  userId: string
  sessionId: string
  expectedQueueRevision: number
  orderedSubmissionIds: string[]
}

export interface ClaimAndPromoteQueuedInput {
  userId: string
  sessionId: string
  draftId: string
  submissionId?: string
  savedDraftVersion: number
  baseDigest: string
  conversationTitle?: string
}

export function mapQueuedSubmissionRow(row: Record<string, unknown>): QueuedSubmission {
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
    clientMessageId: String(row.client_message_id),
    message: String(row.message),
    attachments,
    ...(typeof row.model_preference === "string" && row.model_preference ? { modelPreference: row.model_preference } : {}),
    ...(typeof row.reasoning_effort === "string" && row.reasoning_effort ? { reasoningEffort: row.reasoning_effort as any } : {}),
    position: Number(row.position ?? 0),
    status: (row.status as AgentQueuedSubmissionStatus) || "pending",
    ...(typeof row.promoted_turn_id === "string" && row.promoted_turn_id ? { promotedTurnId: row.promoted_turn_id } : {}),
    createdAt: Number(row.created_at ?? 0) * 1000,
    updatedAt: Number(row.updated_at ?? 0) * 1000,
  }
}

export async function getQueueRevision(
  db: D1Database,
  userId: string,
  sessionId: string,
): Promise<number> {
  const row = await db.prepare(
    "SELECT queue_revision FROM chat_sessions_v3 WHERE user_id = ? AND id = ?",
  ).bind(userId, sessionId).first<{ queue_revision?: number }>()
  return Number(row?.queue_revision ?? 0)
}

export async function listQueuedSubmissions(
  db: D1Database,
  userId: string,
  sessionId: string,
): Promise<{ queueRevision: number; submissions: QueuedSubmission[] }> {
  const [sessionRow, rows] = await Promise.all([
    db.prepare(
      "SELECT queue_revision FROM chat_sessions_v3 WHERE user_id = ? AND id = ?",
    ).bind(userId, sessionId).first<{ queue_revision?: number }>(),
    db.prepare(
      `SELECT * FROM chat_queued_submissions_v3
       WHERE user_id = ? AND session_id = ? AND status = 'pending'
       ORDER BY position ASC, created_at ASC`,
    ).bind(userId, sessionId).all<Record<string, unknown>>(),
  ])

  const queueRevision = Number(sessionRow?.queue_revision ?? 0)
  const submissions = (rows.results || []).map(mapQueuedSubmissionRow)
  return { queueRevision, submissions }
}

export async function enqueueSubmission(
  db: D1Database,
  input: EnqueueSubmissionInput,
): Promise<{ submission: QueuedSubmission; queueRevision: number }> {
  // Idempotency check on (user_id, session_id, client_message_id)
  const existing = await db.prepare(
    "SELECT * FROM chat_queued_submissions_v3 WHERE user_id = ? AND session_id = ? AND client_message_id = ?",
  ).bind(input.userId, input.sessionId, input.clientMessageId).first<Record<string, unknown>>()

  if (existing) {
    const revision = await getQueueRevision(db, input.userId, input.sessionId)
    return { submission: mapQueuedSubmissionRow(existing), queueRevision: revision }
  }

  const attachments = input.attachments ?? []
  const attachmentsJson = JSON.stringify(attachments)
  const inputHash = await computeAgentInputHash({
    sessionId: input.sessionId,
    message: input.message,
    attachments,
    modelPreference: input.modelPreference,
    reasoningEffort: input.reasoningEffort,
  })

  const posRow = await db.prepare(
    `SELECT COALESCE(MAX(position), -1) + 1 AS next_pos
     FROM chat_queued_submissions_v3
     WHERE user_id = ? AND session_id = ? AND status = 'pending'`,
  ).bind(input.userId, input.sessionId).first<{ next_pos?: number }>()
  const position = Number(posRow?.next_pos ?? 0)

  const id = crypto.randomUUID()

  await db.batch([
    db.prepare(
      `INSERT INTO chat_queued_submissions_v3 (
         user_id, id, session_id, client_message_id, message,
         attachments, model_preference, reasoning_effort, position,
         status, input_hash, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, unixepoch(), unixepoch())`,
    ).bind(
      input.userId,
      id,
      input.sessionId,
      input.clientMessageId,
      input.message,
      attachmentsJson,
      input.modelPreference ?? null,
      input.reasoningEffort ?? null,
      position,
      inputHash,
    ),
    db.prepare(
      `UPDATE chat_sessions_v3
       SET queue_revision = queue_revision + 1, updated_at = unixepoch()
       WHERE user_id = ? AND id = ?`,
    ).bind(input.userId, input.sessionId),
  ])

  const created = await db.prepare(
    "SELECT * FROM chat_queued_submissions_v3 WHERE user_id = ? AND id = ?",
  ).bind(input.userId, id).first<Record<string, unknown>>()

  const revision = await getQueueRevision(db, input.userId, input.sessionId)
  return {
    submission: created ? mapQueuedSubmissionRow(created) : {
      id,
      sessionId: input.sessionId,
      clientMessageId: input.clientMessageId,
      message: input.message,
      attachments,
      ...(input.modelPreference ? { modelPreference: input.modelPreference } : {}),
      ...(input.reasoningEffort ? { reasoningEffort: input.reasoningEffort as any } : {}),
      position,
      status: "pending",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
    queueRevision: revision,
  }
}

export async function updateQueuedSubmission(
  db: D1Database,
  input: UpdateQueuedSubmissionInput,
): Promise<{ submission: QueuedSubmission; queueRevision: number } | null> {
  const existing = await db.prepare(
    "SELECT * FROM chat_queued_submissions_v3 WHERE user_id = ? AND session_id = ? AND id = ? AND status = 'pending'",
  ).bind(input.userId, input.sessionId, input.submissionId).first<Record<string, unknown>>()

  if (!existing) return null

  const message = input.message !== undefined ? input.message : String(existing.message)
  let attachments = existing.attachments ? (typeof existing.attachments === "string" ? JSON.parse(existing.attachments) : existing.attachments) : []
  if (input.attachments !== undefined) attachments = input.attachments
  const attachmentsJson = JSON.stringify(attachments)

  const modelPreference = input.modelPreference !== undefined ? input.modelPreference : (existing.model_preference as string | undefined)
  const reasoningEffort = input.reasoningEffort !== undefined ? input.reasoningEffort : (existing.reasoning_effort as string | undefined)

  const inputHash = await computeAgentInputHash({
    sessionId: input.sessionId,
    message,
    attachments,
    modelPreference,
    reasoningEffort,
  })

  await db.batch([
    db.prepare(
      `UPDATE chat_queued_submissions_v3
       SET message = ?, attachments = ?, model_preference = ?, reasoning_effort = ?,
           input_hash = ?, updated_at = unixepoch()
       WHERE user_id = ? AND session_id = ? AND id = ? AND status = 'pending'`,
    ).bind(
      message,
      attachmentsJson,
      modelPreference ?? null,
      reasoningEffort ?? null,
      inputHash,
      input.userId,
      input.sessionId,
      input.submissionId,
    ),
    db.prepare(
      `UPDATE chat_sessions_v3
       SET queue_revision = queue_revision + 1, updated_at = unixepoch()
       WHERE user_id = ? AND id = ?`,
    ).bind(input.userId, input.sessionId),
  ])

  const updated = await db.prepare(
    "SELECT * FROM chat_queued_submissions_v3 WHERE user_id = ? AND id = ?",
  ).bind(input.userId, input.submissionId).first<Record<string, unknown>>()

  const revision = await getQueueRevision(db, input.userId, input.sessionId)
  return updated ? { submission: mapQueuedSubmissionRow(updated), queueRevision: revision } : null
}

export async function removeQueuedSubmission(
  db: D1Database,
  userId: string,
  sessionId: string,
  submissionId: string,
): Promise<{ ok: boolean; queueRevision: number }> {
  const result = await db.batch([
    db.prepare(
      `UPDATE chat_queued_submissions_v3
       SET status = 'removed', updated_at = unixepoch()
       WHERE user_id = ? AND session_id = ? AND id = ? AND status = 'pending'`,
    ).bind(userId, sessionId, submissionId),
    db.prepare(
      `UPDATE chat_sessions_v3
       SET queue_revision = queue_revision + 1, updated_at = unixepoch()
       WHERE user_id = ? AND id = ?`,
    ).bind(userId, sessionId),
  ])

  const changes = (result[0] as { meta?: { changes?: number } })?.meta?.changes ?? 0
  const revision = await getQueueRevision(db, userId, sessionId)
  return { ok: changes > 0, queueRevision: revision }
}

export async function restoreQueuedSubmission(
  db: D1Database,
  userId: string,
  sessionId: string,
  submissionId: string,
): Promise<{ submission: QueuedSubmission; queueRevision: number } | null> {
  const existing = await db.prepare(
    "SELECT * FROM chat_queued_submissions_v3 WHERE user_id = ? AND session_id = ? AND id = ? AND status = 'removed'",
  ).bind(userId, sessionId, submissionId).first<Record<string, unknown>>()

  if (!existing) return null

  const posRow = await db.prepare(
    `SELECT COALESCE(MAX(position), -1) + 1 AS next_pos
     FROM chat_queued_submissions_v3
     WHERE user_id = ? AND session_id = ? AND status = 'pending'`,
  ).bind(userId, sessionId).first<{ next_pos?: number }>()
  const nextPos = Number(posRow?.next_pos ?? 0)

  await db.batch([
    db.prepare(
      `UPDATE chat_queued_submissions_v3
       SET status = 'pending', position = ?, updated_at = unixepoch()
       WHERE user_id = ? AND session_id = ? AND id = ? AND status = 'removed'`,
    ).bind(nextPos, userId, sessionId, submissionId),
    db.prepare(
      `UPDATE chat_sessions_v3
       SET queue_revision = queue_revision + 1, updated_at = unixepoch()
       WHERE user_id = ? AND id = ?`,
    ).bind(userId, sessionId),
  ])

  const restored = await db.prepare(
    "SELECT * FROM chat_queued_submissions_v3 WHERE user_id = ? AND id = ?",
  ).bind(userId, submissionId).first<Record<string, unknown>>()

  const revision = await getQueueRevision(db, userId, sessionId)
  return restored ? { submission: mapQueuedSubmissionRow(restored), queueRevision: revision } : null
}

export async function reorderQueueSubmissions(
  db: D1Database,
  input: ReorderQueueInput,
): Promise<{ ok: true; queueRevision: number; submissions: QueuedSubmission[] } | { ok: false; reason: "revision_mismatch" | "invalid_ids" }> {
  const currentRevision = await getQueueRevision(db, input.userId, input.sessionId)
  if (currentRevision !== input.expectedQueueRevision) {
    return { ok: false, reason: "revision_mismatch" }
  }

  const existingPending = await db.prepare(
    "SELECT id FROM chat_queued_submissions_v3 WHERE user_id = ? AND session_id = ? AND status = 'pending'",
  ).bind(input.userId, input.sessionId).all<{ id: string }>()

  const existingPendingIds = new Set((existingPending.results || []).map((r) => r.id))
  const uniqueIds = new Set(input.orderedSubmissionIds)

  if (
    uniqueIds.size !== input.orderedSubmissionIds.length ||
    uniqueIds.size !== existingPendingIds.size
  ) {
    return { ok: false, reason: "invalid_ids" }
  }

  for (const id of uniqueIds) {
    if (!existingPendingIds.has(id)) {
      return { ok: false, reason: "invalid_ids" }
    }
  }

  const statements: D1PreparedStatement[] = []
  input.orderedSubmissionIds.forEach((id, index) => {
    statements.push(
      db.prepare(
        `UPDATE chat_queued_submissions_v3
         SET position = ?, updated_at = unixepoch()
         WHERE user_id = ? AND session_id = ? AND id = ? AND status = 'pending'
           AND (SELECT queue_revision FROM chat_sessions_v3 WHERE user_id = ? AND id = ?) = ?`,
      ).bind(index, input.userId, input.sessionId, id, input.userId, input.sessionId, input.expectedQueueRevision),
    )
  })

  statements.push(
    db.prepare(
      `UPDATE chat_sessions_v3
       SET queue_revision = ? + 1, updated_at = unixepoch()
       WHERE user_id = ? AND id = ? AND queue_revision = ?`,
    ).bind(input.expectedQueueRevision, input.userId, input.sessionId, input.expectedQueueRevision),
  )

  const batchResults = await db.batch(statements)
  const sessionUpdateResult = batchResults[batchResults.length - 1] as { meta?: { changes?: number } } | undefined
  if ((sessionUpdateResult?.meta?.changes ?? 0) === 0) {
    return { ok: false, reason: "revision_mismatch" }
  }

  const updated = await listQueuedSubmissions(db, input.userId, input.sessionId)
  return { ok: true, queueRevision: updated.queueRevision, submissions: updated.submissions }
}

export type ClaimAndPromoteResult =
  | { ok: true; turn: AgentTurnRecordV3; submission: QueuedSubmission }
  | { ok: false; reason: "no_pending_submission" | "session_busy" | "session_draft_mismatch" }

export async function claimAndPromoteQueuedSubmission(
  db: D1Database,
  input: ClaimAndPromoteQueuedInput,
): Promise<ClaimAndPromoteResult> {
  // 1. Verify session exists and is bound to matching draft
  const sessionRow = await db.prepare(
    "SELECT draft_id, active_turn_id FROM chat_sessions_v3 WHERE user_id = ? AND id = ?",
  ).bind(input.userId, input.sessionId).first<{ draft_id?: string; active_turn_id?: string }>()

  if (sessionRow?.draft_id && sessionRow.draft_id !== input.draftId) {
    return { ok: false, reason: "session_draft_mismatch" }
  }

  // 2. Verify no active turn
  const activeTurn = await getActiveSessionTurn(db, input.userId, input.sessionId)
  if (activeTurn) {
    return { ok: false, reason: "session_busy" }
  }

  // 3. Find target pending submission
  let targetRow: Record<string, unknown> | null = null
  if (input.submissionId) {
    targetRow = await db.prepare(
      "SELECT * FROM chat_queued_submissions_v3 WHERE user_id = ? AND session_id = ? AND id = ? AND status = 'pending'",
    ).bind(input.userId, input.sessionId, input.submissionId).first<Record<string, unknown>>()
  } else {
    targetRow = await db.prepare(
      `SELECT * FROM chat_queued_submissions_v3
       WHERE user_id = ? AND session_id = ? AND status = 'pending'
       ORDER BY position ASC, created_at ASC LIMIT 1`,
    ).bind(input.userId, input.sessionId).first<Record<string, unknown>>()
  }

  if (!targetRow) {
    return { ok: false, reason: "no_pending_submission" }
  }

  const submission = mapQueuedSubmissionRow(targetRow)
  const turnId = crypto.randomUUID()
  const userMessageId = crypto.randomUUID()

  const inputHash = await computeAgentInputHash({
    draftId: input.draftId,
    message: submission.message,
    attachments: submission.attachments,
    baseDigest: input.baseDigest,
    savedDraftVersion: input.savedDraftVersion,
    modelPreference: submission.modelPreference,
    reasoningEffort: submission.reasoningEffort,
  })

  const conversationTitle = input.conversationTitle?.trim() || "New Chat"

  try {
    const statements: D1PreparedStatement[] = [
      // Update session row: track active turn and increment queue revision
      db.prepare(
        `INSERT INTO chat_sessions_v3 (user_id, id, draft_id, conversation_title, active_turn_id, queue_revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, unixepoch(), unixepoch())
         ON CONFLICT (user_id, id) DO UPDATE SET
           active_turn_id = excluded.active_turn_id,
           queue_revision = queue_revision + 1,
           updated_at = unixepoch()`,
      ).bind(input.userId, input.sessionId, input.draftId, conversationTitle, turnId),

      // Mark submission promoted
      db.prepare(
        `UPDATE chat_queued_submissions_v3
         SET status = 'promoted', promoted_turn_id = ?, updated_at = unixepoch()
         WHERE user_id = ? AND session_id = ? AND id = ? AND status = 'pending'`,
      ).bind(turnId, input.userId, input.sessionId, submission.id),

      // Insert new turn into chat_turns_v3
      db.prepare(
        `INSERT INTO chat_turns_v3 (
           user_id, turn_id, session_id, draft_id, status, input_hash,
           base_draft_version, base_draft_digest, source_queue_id,
           model_preference, reasoning_effort, user_prompt, attachments,
           last_event_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, 0, unixepoch(), unixepoch())`,
      ).bind(
        input.userId,
        turnId,
        input.sessionId,
        input.draftId,
        inputHash,
        input.savedDraftVersion,
        input.baseDigest,
        submission.id,
        submission.modelPreference ?? null,
        submission.reasoningEffort ?? null,
        submission.message,
        JSON.stringify(submission.attachments),
      ),

      // Insert visible user message once
      db.prepare(
        `INSERT INTO chat_messages_v3 (user_id, id, session_id, turn_id, sequence, role, display_kind, content, created_at)
         VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(sequence), 0) + 1 FROM chat_messages_v3 WHERE user_id = ? AND session_id = ?), 'user', 'text', ?, unixepoch())`,
      ).bind(
        input.userId,
        userMessageId,
        input.sessionId,
        turnId,
        input.userId,
        input.sessionId,
        submission.message,
      ),
    ]

    await db.batch(statements)

    const createdTurn = await getAgentTurn(db, input.userId, turnId)
    if (!createdTurn) {
      return { ok: false, reason: "session_busy" }
    }

    return {
      ok: true,
      turn: createdTurn,
      submission: { ...submission, status: "promoted", promotedTurnId: turnId },
    }
  } catch (error) {
    const errorStr = String(error)
    if (errorStr.includes("UNIQUE constraint failed") || errorStr.includes("idx_chat_turns_v3_one_active_session")) {
      return { ok: false, reason: "session_busy" }
    }
    throw error
  }
}
