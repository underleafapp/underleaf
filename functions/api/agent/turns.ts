import {
  agentTurnStatusSchema,
  hashAgentRequest,
  type AgentTurnStatus,
  normalizeAgentMessages,
} from "../../../src/types/agent-protocol"

const TERMINAL_STATUSES = ["completed", "failed", "cancelled"] as const
const ACTIVE_STATUSES = ["queued", "running", "waiting_user", "waiting_compile", "waiting_continue"] as const
const DEFAULT_LEASE_MS = 4 * 60 * 1000

export interface AgentTurnRecord {
  userId: string
  turnId: string
  sessionId: string
  draftId?: string
  status: AgentTurnStatus
  requestHash: string
  baseDocumentDigest?: string
  latestDocumentDigest?: string
  documentRevision?: number
  documentCloudVersion?: number
  leaseId?: string
  leaseExpiresAt?: number
  cancelRequested: boolean
  cancelRequestedAt?: number
  questionId?: string
  resumeToken?: string
  compileAttempts: number
  lastEventId: number
  terminalMessageId?: string
  errorCode?: string
  errorMessage?: string
  payload?: unknown
  createdAt: number
  updatedAt: number
}

export interface StartAgentTurnInput {
  userId: string
  turnId: string
  sessionId: string
  draftId?: string
  requestHash?: string
  request?: unknown
  baseDocumentDigest?: string
  latestDocumentDigest?: string
  documentRevision?: number
  documentCloudVersion?: number
  payload?: unknown
}

export type StartAgentTurnResult =
  | { ok: true; created: boolean; turn: AgentTurnRecord }
  | { ok: false; reason: "conflict" | "session_busy" | "session_not_found" | "session_draft_mismatch"; turn?: AgentTurnRecord }

export type AcquireAgentTurnResult =
  | { ok: true; turn: AgentTurnRecord; leaseId: string }
  | { ok: false; reason: "not_found" | "busy" | "terminal" | "cancelled"; turn?: AgentTurnRecord }

function changesOf(result: unknown): number {
  const changes = (result as { meta?: { changes?: number } } | undefined)?.meta?.changes
  return typeof changes === "number" ? changes : 0
}

function unixSeconds(nowMs: number): number {
  return Math.floor(nowMs / 1000)
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function parsePayload(value: unknown): unknown {
  if (typeof value !== "string") return undefined
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

export function mapAgentTurnRow(row: Record<string, unknown>): AgentTurnRecord {
  const rawStatus = agentTurnStatusSchema.safeParse(row.status)
  const status: AgentTurnStatus = rawStatus.success ? rawStatus.data : "failed"
  return {
    userId: String(row.user_id),
    turnId: String(row.turn_id),
    sessionId: String(row.session_id),
    ...(optionalString(row.draft_id) ? { draftId: String(row.draft_id) } : {}),
    status,
    requestHash: String(row.request_hash ?? ""),
    ...(optionalString(row.base_document_digest) ? { baseDocumentDigest: String(row.base_document_digest) } : {}),
    ...(optionalString(row.latest_document_digest) ? { latestDocumentDigest: String(row.latest_document_digest) } : {}),
    ...(optionalNumber(row.document_revision) !== undefined ? { documentRevision: optionalNumber(row.document_revision) } : {}),
    ...(optionalNumber(row.document_cloud_version) !== undefined ? { documentCloudVersion: optionalNumber(row.document_cloud_version) } : {}),
    ...(optionalString(row.lease_id) ? { leaseId: String(row.lease_id) } : {}),
    ...(optionalNumber(row.lease_expires_at) !== undefined ? { leaseExpiresAt: Number(row.lease_expires_at) * 1000 } : {}),
    cancelRequested: row.cancel_requested === 1 || row.cancel_requested === true,
    ...(optionalNumber(row.cancel_requested_at) !== undefined ? { cancelRequestedAt: Number(row.cancel_requested_at) * 1000 } : {}),
    ...(optionalString(row.question_id) ? { questionId: String(row.question_id) } : {}),
    ...(optionalString(row.resume_token) ? { resumeToken: String(row.resume_token) } : {}),
    compileAttempts: optionalNumber(row.compile_attempts) ?? 0,
    lastEventId: optionalNumber(row.last_event_id) ?? 0,
    ...(optionalString(row.terminal_message_id) ? { terminalMessageId: String(row.terminal_message_id) } : {}),
    ...(optionalString(row.error_code) ? { errorCode: String(row.error_code) } : {}),
    ...(optionalString(row.error_message) ? { errorMessage: String(row.error_message) } : {}),
    ...(parsePayload(row.payload) !== undefined ? { payload: parsePayload(row.payload) } : {}),
    createdAt: (optionalNumber(row.created_at) ?? 0) * 1000,
    updatedAt: (optionalNumber(row.updated_at) ?? 0) * 1000,
  }
}

export async function getAgentTurn(
  db: D1Database,
  userId: string,
  turnId: string,
): Promise<AgentTurnRecord | null> {
  const row = await db.prepare(
    "SELECT * FROM chat_agent_turns WHERE user_id = ? AND turn_id = ?",
  ).bind(userId, turnId).first<Record<string, unknown>>()
  return row ? mapAgentTurnRow(row) : null
}

export async function getSessionTurn(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
): Promise<AgentTurnRecord | null> {
  const row = await db.prepare(
    "SELECT * FROM chat_agent_turns WHERE user_id = ? AND session_id = ? AND turn_id = ?",
  ).bind(userId, sessionId, turnId).first<Record<string, unknown>>()
  return row ? mapAgentTurnRow(row) : null
}

export async function getActiveSessionTurn(
  db: D1Database,
  userId: string,
  sessionId: string,
): Promise<AgentTurnRecord | null> {
  const row = await db.prepare(
    `SELECT * FROM chat_agent_turns
     WHERE user_id = ? AND session_id = ? AND status IN ('queued', 'running', 'waiting_user', 'waiting_compile', 'waiting_continue')
     ORDER BY updated_at DESC LIMIT 1`,
  ).bind(userId, sessionId).first<Record<string, unknown>>()
  return row ? mapAgentTurnRow(row) : null
}

/**
 * Insert a turn before opening an SSE stream. The turn ID is the idempotency
 * key. A repeated request with the same ID and a different payload is a
 * conflict; a repeated request with the same hash returns the existing turn.
 */
export async function startAgentTurn(input: StartAgentTurnInput, db: D1Database, nowMs = Date.now()): Promise<StartAgentTurnResult> {
  const requestHash = input.requestHash ?? await hashAgentRequest(input.request ?? {
    turnId: input.turnId,
    sessionId: input.sessionId,
    draftId: input.draftId,
  })
  if (!/^[0-9a-f]{64}$/i.test(requestHash)) return { ok: false, reason: "conflict" }

  // Never create an orphan turn. The session lookup is owner-scoped and the
  // existing association is immutable once set; callers must persist a new
  // session before creating its first durable turn.
  const session = await db.prepare(
    "SELECT draft_id FROM chat_sessions WHERE user_id = ? AND id = ?",
  ).bind(input.userId, input.sessionId).first<{ draft_id?: string | null }>()
  if (!session) return { ok: false, reason: "session_not_found" }
  if (input.draftId && session.draft_id && input.draftId !== session.draft_id) {
    return { ok: false, reason: "session_draft_mismatch" }
  }

  const existing = await getAgentTurn(db, input.userId, input.turnId)
  if (existing) {
    return existing.requestHash === requestHash
      ? { ok: true, created: false, turn: existing }
      : { ok: false, reason: "conflict", turn: existing }
  }

  const active = await getActiveSessionTurn(db, input.userId, input.sessionId)
  if (active) return { ok: false, reason: "session_busy", turn: active }

  const now = unixSeconds(nowMs)
  try {
    const result = await db.prepare(
      `INSERT INTO chat_agent_turns
       (user_id, turn_id, session_id, draft_id, status, request_hash,
        base_document_digest, latest_document_digest, document_revision,
        document_cloud_version, payload, created_at, updated_at)
       SELECT ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM chat_sessions WHERE user_id = ? AND id = ?)
         AND NOT EXISTS (SELECT 1 FROM chat_session_tombstones WHERE user_id = ? AND session_id = ?)`,
    ).bind(
      input.userId,
      input.turnId,
      input.sessionId,
      input.draftId ?? null,
      requestHash,
      input.baseDocumentDigest ?? null,
      input.latestDocumentDigest ?? null,
      input.documentRevision ?? null,
      input.documentCloudVersion ?? null,
      input.payload === undefined ? null : JSON.stringify(input.payload),
      now,
      now,
      input.userId,
      input.sessionId,
      input.userId,
      input.sessionId,
    ).run()
    if (changesOf(result) === 0) {
      const raced = await getAgentTurn(db, input.userId, input.turnId)
      if (raced?.requestHash === requestHash) return { ok: true, created: false, turn: raced }
      const stillExists = await db.prepare(
        "SELECT 1 AS present FROM chat_sessions WHERE user_id = ? AND id = ?",
      ).bind(input.userId, input.sessionId).first<{ present: number }>()
      if (!stillExists) return { ok: false, reason: "session_not_found" }
      return { ok: false, reason: raced?.sessionId === input.sessionId ? "conflict" : "session_busy", turn: raced ?? undefined }
    }
  } catch {
    // A partial unique index protects the session from two active turns. A
    // concurrent insert can therefore race the preflight lookup safely.
    const raced = await getAgentTurn(db, input.userId, input.turnId)
    if (raced?.requestHash === requestHash) return { ok: true, created: false, turn: raced }
    const activeAfterRace = await getActiveSessionTurn(db, input.userId, input.sessionId)
    if (activeAfterRace) return { ok: false, reason: "session_busy", turn: activeAfterRace }
    throw new Error("Unable to create agent turn")
  }

  const created = await getAgentTurn(db, input.userId, input.turnId)
  if (!created) throw new Error("Agent turn was inserted but could not be read")
  return { ok: true, created: true, turn: created }
}

/** Atomically acquire or renew the lease used by all turn resume paths. */
export async function acquireAgentTurn(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  leaseId = crypto.randomUUID(),
  nowMs = Date.now(),
  leaseMs = DEFAULT_LEASE_MS,
  expectedResumeToken?: string,
): Promise<AcquireAgentTurnResult> {
  const now = unixSeconds(nowMs)
  const expires = unixSeconds(nowMs + leaseMs)
  const result = await db.prepare(
    `UPDATE chat_agent_turns
     SET status = 'running', lease_id = ?, lease_expires_at = ?, updated_at = ?
     WHERE user_id = ? AND session_id = ? AND turn_id = ?
       AND status IN ('queued', 'running', 'waiting_user', 'waiting_compile', 'waiting_continue')
       AND cancel_requested = 0
       AND (status = 'queued' OR status = 'running' OR (? IS NOT NULL AND resume_token = ?))
       AND (lease_id IS NULL OR lease_expires_at IS NULL OR lease_expires_at <= ? OR lease_id = ?)`
  ).bind(leaseId, expires, now, userId, sessionId, turnId, expectedResumeToken ?? null, expectedResumeToken ?? null, now, leaseId).run()
  const turn = await getSessionTurn(db, userId, sessionId, turnId)
  if (!turn) return { ok: false, reason: "not_found" }
  if (turn.cancelRequested) return { ok: false, reason: "cancelled", turn }
  if (changesOf(result) === 1) return { ok: true, turn, leaseId }
  if (TERMINAL_STATUSES.includes(turn.status as (typeof TERMINAL_STATUSES)[number])) return { ok: false, reason: "terminal", turn }
  return { ok: false, reason: "busy", turn }
}

export async function renewAgentTurnLease(
  db: D1Database,
  userId: string,
  turnId: string,
  leaseId: string,
  nowMs = Date.now(),
  leaseMs = DEFAULT_LEASE_MS,
): Promise<boolean> {
  const result = await db.prepare(
    `UPDATE chat_agent_turns SET lease_expires_at = ?, updated_at = ?
     WHERE user_id = ? AND turn_id = ? AND lease_id = ?
       AND status IN ('running', 'waiting_user', 'waiting_compile', 'waiting_continue')
       AND cancel_requested = 0`,
  ).bind(unixSeconds(nowMs + leaseMs), unixSeconds(nowMs), userId, turnId, leaseId).run()
  return changesOf(result) === 1
}

export async function releaseAgentTurnLease(
  db: D1Database,
  userId: string,
  turnId: string,
  leaseId: string,
): Promise<boolean> {
  const result = await db.prepare(
    "UPDATE chat_agent_turns SET lease_id = NULL, lease_expires_at = NULL, updated_at = ? WHERE user_id = ? AND turn_id = ? AND lease_id = ?",
  ).bind(unixSeconds(Date.now()), userId, turnId, leaseId).run()
  return changesOf(result) === 1
}

export async function recordAgentEvent(
  db: D1Database,
  userId: string,
  turnId: string,
  leaseId: string,
  eventId: number,
): Promise<boolean> {
  if (!Number.isInteger(eventId) || eventId < 0) return false
  const result = await db.prepare(
    `UPDATE chat_agent_turns SET last_event_id = ?, updated_at = ?
     WHERE user_id = ? AND turn_id = ? AND lease_id = ? AND last_event_id < ?`,
  ).bind(eventId, unixSeconds(Date.now()), userId, turnId, leaseId, eventId).run()
  return changesOf(result) === 1
}

export async function requestAgentTurnCancellation(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  nowMs = Date.now(),
): Promise<AgentTurnRecord | null> {
  const turn = await getSessionTurn(db, userId, sessionId, turnId)
  if (!turn) return null
  if (TERMINAL_STATUSES.includes(turn.status as (typeof TERMINAL_STATUSES)[number])) return turn
  const now = unixSeconds(nowMs)
  await db.prepare(
    `UPDATE chat_agent_turns
     SET cancel_requested = 1, cancel_requested_at = ?,
         status = 'cancelled', lease_id = NULL, lease_expires_at = NULL,
         updated_at = ?
     WHERE user_id = ? AND session_id = ? AND turn_id = ?
       AND status IN ('queued', 'running', 'waiting_user', 'waiting_compile', 'waiting_continue')`,
  ).bind(now, now, userId, sessionId, turnId).run()
  return getSessionTurn(db, userId, sessionId, turnId)
}

export async function isAgentTurnCancellationRequested(
  db: D1Database,
  userId: string,
  turnId: string,
): Promise<boolean> {
  const row = await db.prepare(
    "SELECT cancel_requested, status FROM chat_agent_turns WHERE user_id = ? AND turn_id = ?",
  ).bind(userId, turnId).first<{ cancel_requested?: number; status?: string }>()
  return row?.cancel_requested === 1 || row?.status === "cancelled"
}

export async function setAgentTurnWaiting(
  db: D1Database,
  input: {
    userId: string
    sessionId: string
    turnId: string
    leaseId: string
    status: Extract<AgentTurnStatus, "waiting_user" | "waiting_compile" | "waiting_continue">
    questionId?: string | null
    resumeToken?: string | null
    compileAttempts?: number
  },
): Promise<boolean> {
  const result = await db.prepare(
    `UPDATE chat_agent_turns
     SET status = ?, question_id = ?, resume_token = ?,
         compile_attempts = COALESCE(?, compile_attempts),
         lease_id = NULL, lease_expires_at = NULL, updated_at = ?
     WHERE user_id = ? AND session_id = ? AND turn_id = ? AND lease_id = ? AND cancel_requested = 0`,
  ).bind(
    input.status,
    input.questionId ?? null,
    input.resumeToken ?? null,
    input.compileAttempts ?? null,
    unixSeconds(Date.now()),
    input.userId,
    input.sessionId,
    input.turnId,
    input.leaseId,
  ).run()
  return changesOf(result) === 1
}

export async function incrementCompileAttempt(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  leaseId: string,
  maxAttempts = 3,
): Promise<number | null> {
  const result = await db.prepare(
    `UPDATE chat_agent_turns SET compile_attempts = compile_attempts + 1, updated_at = ?
     WHERE user_id = ? AND session_id = ? AND turn_id = ? AND lease_id = ?
       AND status IN ('running', 'waiting_compile') AND compile_attempts < ?`,
  ).bind(unixSeconds(Date.now()), userId, sessionId, turnId, leaseId, maxAttempts).run()
  if (changesOf(result) !== 1) return null
  const turn = await getSessionTurn(db, userId, sessionId, turnId)
  return turn?.compileAttempts ?? null
}

export async function finishAgentTurn(
  db: D1Database,
  input: {
    userId: string
    sessionId: string
    turnId: string
    leaseId?: string
    status: Extract<AgentTurnStatus, "completed" | "failed" | "cancelled">
    terminalMessageId?: string | null
    errorCode?: string | null
    errorMessage?: string | null
    latestDocumentDigest?: string | null
  },
): Promise<boolean> {
  // A worker must prove ownership of the lease before it can terminalize a
  // running turn. Queued turns are cancelled directly by
  // requestAgentTurnCancellation and do not use this path.
  if (!input.leaseId) return false
  const result = await db.prepare(
    `UPDATE chat_agent_turns
     SET status = ?, terminal_message_id = ?, error_code = ?, error_message = ?,
         latest_document_digest = COALESCE(?, latest_document_digest),
         lease_id = NULL, lease_expires_at = NULL, updated_at = ?
     WHERE user_id = ? AND session_id = ? AND turn_id = ?
       AND status NOT IN ('completed', 'failed', 'cancelled')
       AND lease_id = ?`,
  ).bind(
    input.status,
    input.terminalMessageId ?? null,
    input.errorCode ?? null,
    input.errorMessage ?? null,
    input.latestDocumentDigest ?? null,
    unixSeconds(Date.now()),
    input.userId,
    input.sessionId,
    input.turnId,
    input.leaseId,
  ).run()
  return changesOf(result) === 1
}

/**
 * Maintain a small denormalized pointer on chat_sessions for fast session
 * hydration. The durable row in chat_agent_turns remains authoritative; this
 * helper is best-effort during rolling migration and can safely be retried.
 */
export async function mirrorAgentTurnOnSession(
  db: D1Database,
  input: {
    userId: string
    sessionId: string
    turnId: string | null
    status: AgentTurnStatus | null
    errorCode?: string | null
    errorMessage?: string | null
    nowMs?: number
  },
): Promise<boolean> {
  try {
    const result = await db.prepare(
      `UPDATE chat_sessions
       SET active_turn_id = ?, active_turn_status = ?, active_turn_error_code = ?,
           active_turn_error_message = ?, active_turn_updated_at = ?, updated_at = ?
       WHERE user_id = ? AND id = ?`,
    ).bind(
      input.turnId,
      input.status,
      input.errorCode ?? null,
      input.errorMessage ?? null,
      unixSeconds(input.nowMs ?? Date.now()),
      unixSeconds(input.nowMs ?? Date.now()),
      input.userId,
      input.sessionId,
    ).run()
    return changesOf(result) === 1
  } catch {
    // Older workers can run briefly before migration 040 reaches every
    // isolate. The turn table remains the source of truth in that window.
    return false
  }
}

export async function recoverStaleAgentTurn(
  db: D1Database,
  userId: string,
  sessionId: string,
  turnId: string,
  nowMs = Date.now(),
): Promise<boolean> {
  const result = await db.prepare(
    `UPDATE chat_agent_turns
     SET status = 'queued', lease_id = NULL, lease_expires_at = NULL,
         error_code = 'STALE_TURN_RECOVERED', updated_at = ?
     WHERE user_id = ? AND session_id = ? AND turn_id = ?
       AND status IN ('running', 'waiting_user', 'waiting_compile', 'waiting_continue')
       AND cancel_requested = 0
       AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?`,
  ).bind(unixSeconds(nowMs), userId, sessionId, turnId, unixSeconds(nowMs)).run()
  return changesOf(result) === 1
}

/**
 * Normalize message IDs at the persistence boundary without mutating the
 * caller's session object. This helper is kept here because turn recovery
 * and session hydration must use identical legacy-ID behavior.
 */
export function normalizeTurnMessages(value: unknown): ReturnType<typeof normalizeAgentMessages> {
  return normalizeAgentMessages(value)
}

export function isActiveAgentTurnStatus(status: AgentTurnStatus): boolean {
  return (ACTIVE_STATUSES as readonly string[]).includes(status)
}

export function isTerminalAgentTurnStatus(status: AgentTurnStatus): boolean {
  return (TERMINAL_STATUSES as readonly string[]).includes(status)
}
