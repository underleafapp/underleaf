import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  acquireAgentTurn,
  finishAgentTurn,
  getActiveSessionTurn,
  mapAgentTurnRow,
  requestAgentTurnCancellation,
  setAgentTurnWaiting,
  startAgentTurn,
} from "./turns"

const baseRow = {
  user_id: "user-1",
  turn_id: "turn-1",
  session_id: "session-1",
  draft_id: "draft-1",
  status: "queued",
  request_hash: "a".repeat(64),
  base_document_digest: "1234abcd",
  latest_document_digest: null,
  document_revision: 2,
  document_cloud_version: 4,
  lease_id: null,
  lease_expires_at: null,
  cancel_requested: 0,
  cancel_requested_at: null,
  question_id: null,
  resume_token: null,
  compile_attempts: 0,
  last_event_id: 0,
  terminal_message_id: null,
  error_code: null,
  error_message: null,
  payload: null,
  created_at: 100,
  updated_at: 100,
}

function makeDb(firstValues: unknown[], runValues: unknown[] = [{ meta: { changes: 1 } }]) {
  const first = vi.fn()
  for (const value of firstValues) first.mockResolvedValueOnce(value)
  const run = vi.fn()
  for (const value of runValues) run.mockResolvedValueOnce(value)
  const bind = vi.fn(() => ({ first, run }))
  const prepare = vi.fn(() => ({ bind }))
  return { db: { prepare } as unknown as D1Database, first, run, prepare }
}

beforeEach(() => vi.restoreAllMocks())

describe("durable agent turns", () => {
  it("maps invalid persisted status to a visible failed recovery state", () => {
    const mapped = mapAgentTurnRow({ ...baseRow, status: "corrupt", payload: '{"kind":"legacy"}' })
    expect(mapped.status).toBe("failed")
    expect(mapped.payload).toEqual({ kind: "legacy" })
    expect(mapped.createdAt).toBe(100_000)
  })

  it("inserts a turn before generation and returns the durable record", async () => {
    const inserted = { ...baseRow }
    const { db, run } = makeDb([{ draft_id: "draft-1" }, null, null, inserted], [{ meta: { changes: 1 } }])
    const result = await startAgentTurn({
      userId: "user-1",
      turnId: "turn-1",
      sessionId: "session-1",
      draftId: "draft-1",
      requestHash: "a".repeat(64),
      payload: { type: "user_message", message: "Hello" },
    }, db, 100_000)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.created).toBe(true)
      expect(result.turn.turnId).toBe("turn-1")
      expect(result.turn.status).toBe("queued")
    }
    expect(run).toHaveBeenCalledOnce()
  })

  it("returns the existing turn for an idempotent duplicate", async () => {
    const existing = { ...baseRow, status: "running" }
    const { db } = makeDb([{ draft_id: "draft-1" }, existing])
    const result = await startAgentTurn({
      userId: "user-1",
      turnId: "turn-1",
      sessionId: "session-1",
      draftId: "draft-1",
      requestHash: "a".repeat(64),
    }, db)
    expect(result).toMatchObject({ ok: true, created: false })
  })

  it("rejects a duplicate turn ID with a different request hash", async () => {
    const existing = { ...baseRow }
    const { db } = makeDb([{ draft_id: "draft-1" }, existing])
    const result = await startAgentTurn({
      userId: "user-1",
      turnId: "turn-1",
      sessionId: "session-1",
      requestHash: "b".repeat(64),
    }, db)
    expect(result).toMatchObject({ ok: false, reason: "conflict" })
  })

  it("does not create orphan turns or cross-draft turns", async () => {
    const missing = makeDb([null]).db
    await expect(startAgentTurn({
      userId: "user-1", turnId: "turn-1", sessionId: "missing", requestHash: "a".repeat(64),
    }, missing)).resolves.toMatchObject({ ok: false, reason: "session_not_found" })

    const mismatch = makeDb([{ draft_id: "draft-1" }]).db
    await expect(startAgentTurn({
      userId: "user-1", turnId: "turn-1", sessionId: "session-1", draftId: "draft-2", requestHash: "a".repeat(64),
    }, mismatch)).resolves.toMatchObject({ ok: false, reason: "session_draft_mismatch" })
  })

  it("acquires only an unleased turn and returns busy when a lease is live", async () => {
    const leased = { ...baseRow, status: "running", lease_id: "other", lease_expires_at: 999_999 }
    const busyDb = makeDb([leased], [{ meta: { changes: 0 } }]).db
    await expect(acquireAgentTurn(busyDb, "user-1", "session-1", "turn-1", "mine", 100_000)).resolves.toMatchObject({ ok: false, reason: "busy" })

    const claimed = { ...baseRow, status: "running", lease_id: "mine", lease_expires_at: 999_999 }
    const claimDb = makeDb([claimed], [{ meta: { changes: 1 } }]).db
    await expect(acquireAgentTurn(claimDb, "user-1", "session-1", "turn-1", "mine", 100_000)).resolves.toMatchObject({ ok: true, leaseId: "mine" })
  })

  it("releases the lease when a turn waits so token resumes can acquire immediately", async () => {
    const { db, prepare } = makeDb([], [{ meta: { changes: 1 } }])
    await expect(setAgentTurnWaiting(db, {
      userId: "user-1", sessionId: "session-1", turnId: "turn-1", leaseId: "lease-1",
      status: "waiting_user", questionId: "question-1", resumeToken: "resume-1",
    })).resolves.toBe(true)
    expect(prepare.mock.calls[0]?.[0]).toContain("lease_id = NULL")
  })

  it("durably records cancellation and leaves running work cancellable", async () => {
    const running = { ...baseRow, status: "running", lease_id: "lease-1", lease_expires_at: 999_999 }
    const cancelled = { ...running, status: "cancelled", cancel_requested: 1, lease_id: null, lease_expires_at: null }
    const { db } = makeDb([running, cancelled])
    const result = await requestAgentTurnCancellation(db, "user-1", "session-1", "turn-1", 100_000)
    expect(result?.cancelRequested).toBe(true)
    expect(result?.status).toBe("cancelled")
  })

  it("finishes a turn only for its owning lease", async () => {
    const { db, run } = makeDb([], [{ meta: { changes: 1 } }])
    await expect(finishAgentTurn(db, {
      userId: "user-1",
      sessionId: "session-1",
      turnId: "turn-1",
      leaseId: "lease-1",
      status: "completed",
      terminalMessageId: "message-1",
    })).resolves.toBe(true)
    expect(run).toHaveBeenCalledOnce()
  })

  it("uses a session-scoped query for active turn recovery", async () => {
    const active = { ...baseRow, status: "waiting_user" }
    const { db, prepare } = makeDb([active])
    await expect(getActiveSessionTurn(db, "user-1", "session-1")).resolves.toMatchObject({ turnId: "turn-1", status: "waiting_user" })
    expect(prepare.mock.calls[0]?.[0]).toContain("session_id = ?")
  })
})
