import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  startAgentTurn,
  acquireAgentTurnLease,
  renewAgentTurnLease,
  setAgentTurnWaiting,
  finishAgentTurn,
  requestAgentTurnCancellation,
  getActiveSessionTurn,
  acknowledgeAgentTurn,
  mapAgentTurnRowV3,
} from "./turns"

const baseRow = {
  user_id: "user-1",
  turn_id: "turn-1",
  session_id: "session-1",
  draft_id: "draft-1",
  status: "queued",
  input_hash: "a".repeat(64),
  base_draft_version: 2,
  base_draft_digest: "1234abcd",
  r2_checkpoint_key: null,
  checkpoint_version: null,
  checkpoint_digest: null,
  lease_id: null,
  lease_expires_at: null,
  cancel_requested: 0,
  cancel_requested_at: null,
  resume_token: null,
  resume_kind: null,
  error_code: null,
  error_message: null,
  acknowledged_at: null,
  created_at: 100,
  updated_at: 100,
}

function makeDb(options: {
  firstValues?: unknown[]
  runValues?: unknown[]
  batchValues?: unknown[]
} = {}) {
  const firstValues = [...(options.firstValues ?? [])]
  const runValues = [...(options.runValues ?? [{ meta: { changes: 1 } }])]
  const batchValues = options.batchValues ?? [{ meta: { changes: 1 } }]

  const first = vi.fn().mockImplementation(() => Promise.resolve(firstValues.shift() ?? null))
  const run = vi.fn().mockImplementation(() => Promise.resolve(runValues.shift() ?? { meta: { changes: 1 } }))
  const bind = vi.fn(() => ({ first, run }))
  const prepare = vi.fn(() => ({ bind }))
  const batch = vi.fn().mockImplementation(() => Promise.resolve(batchValues))

  return {
    db: { prepare, batch } as unknown as D1Database,
    first,
    run,
    prepare,
    batch,
  }
}

beforeEach(() => vi.restoreAllMocks())

describe("durable agent turns v3", () => {
  it("maps invalid persisted status to failed recovery status", () => {
    const mapped = mapAgentTurnRowV3({ ...baseRow, status: "corrupt" })
    expect(mapped.status).toBe("failed")
    expect(mapped.turnId).toBe("turn-1")
    expect(mapped.createdAt).toBe(100_000)
  })

  it("inserts a queued turn and session row atomically via batch", async () => {
    const { db, batch } = makeDb({
      firstValues: [null, null, null, baseRow], // getAgentTurn -> null, existingSession -> null, getActiveSessionTurn -> null, getAgentTurn after insert
    })

    const result = await startAgentTurn(db, {
      userId: "user-1",
      turnId: "turn-1",
      sessionId: "session-1",
      draftId: "draft-1",
      inputHash: "a".repeat(64),
      baseDraftVersion: 1,
      baseDraftDigest: "digest-1",
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.created).toBe(true)
      expect(result.turn.turnId).toBe("turn-1")
      expect(result.turn.status).toBe("queued")
    }
    expect(batch).toHaveBeenCalledOnce()
  })

  it("returns existing turn for duplicate turnId with identical inputHash", async () => {
    const existing = { ...baseRow, status: "running" }
    const { db } = makeDb({ firstValues: [existing] })

    const result = await startAgentTurn(db, {
      userId: "user-1",
      turnId: "turn-1",
      sessionId: "session-1",
      draftId: "draft-1",
      inputHash: "a".repeat(64),
      baseDraftVersion: 1,
      baseDraftDigest: "digest-1",
    })

    expect(result).toEqual({
      ok: true,
      created: false,
      turn: expect.objectContaining({ turnId: "turn-1", status: "running" }),
    })
  })

  it("rejects duplicate turnId with differing inputHash with idempotency_mismatch", async () => {
    const existing = { ...baseRow, input_hash: "original-hash" }
    const { db } = makeDb({ firstValues: [existing] })

    const result = await startAgentTurn(db, {
      userId: "user-1",
      turnId: "turn-1",
      sessionId: "session-1",
      draftId: "draft-1",
      inputHash: "different-hash",
      baseDraftVersion: 1,
      baseDraftDigest: "digest-1",
    })

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe("idempotency_mismatch")
    }
  })

  it("rejects starting a turn when the session already has an active turn", async () => {
    const active = { ...baseRow, status: "running" }
    const { db } = makeDb({ firstValues: [null, active] }) // getAgentTurn -> null, getActiveSessionTurn -> active

    const result = await startAgentTurn(db, {
      userId: "user-1",
      turnId: "turn-2",
      sessionId: "session-1",
      draftId: "draft-1",
      inputHash: "hash-2",
      baseDraftVersion: 1,
      baseDraftDigest: "digest-1",
    })

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe("session_busy")
    }
  })

  it("acquires lease on turn using compare-and-set", async () => {
    const { db } = makeDb({
      firstValues: [baseRow, { ...baseRow, status: "running", lease_id: "lease-1" }],
    })

    const result = await acquireAgentTurnLease(db, "user-1", "turn-1")
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.turn.status).toBe("running")
      expect(result.leaseId).toBeDefined()
    }
  })

  it("fails to acquire lease when turn is already held by another worker", async () => {
    const { db } = makeDb({
      firstValues: [baseRow, null, { ...baseRow, status: "running", lease_id: "other-lease" }],
    })

    const result = await acquireAgentTurnLease(db, "user-1", "turn-1")
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe("busy")
    }
  })

  it("renews lease before expiry", async () => {
    const { db, run, prepare } = makeDb({ runValues: [{ meta: { changes: 1 } }] })

    const renewed = await renewAgentTurnLease(db, "user-1", "turn-1", "lease-1")
    expect(renewed).toBe(true)
    expect(run).toHaveBeenCalledOnce()
    expect(prepare.mock.calls[0]?.[0]).toContain("cancel_requested = 0")
  })

  it("transitions turn to waiting_user and clears lease", async () => {
    const { db, run, prepare } = makeDb({ runValues: [{ meta: { changes: 1 } }] })

    const result = await setAgentTurnWaiting(db, {
      userId: "user-1",
      sessionId: "session-1",
      turnId: "turn-1",
      leaseId: "lease-1",
      status: "waiting_user",
      resumeToken: "token-1",
      resumeKind: "answer",
    })

    expect(result).toBe(true)
    expect(prepare.mock.calls[0]?.[0]).toContain("lease_id = NULL")
    expect(prepare.mock.calls[0]?.[0]).toContain("status = ?")
  })

  it("finishes turn with terminal status and updates session active_turn_id", async () => {
    const { db, batch } = makeDb()

    const result = await finishAgentTurn(db, {
      userId: "user-1",
      sessionId: "session-1",
      turnId: "turn-1",
      leaseId: "lease-1",
      status: "completed",
    })

    expect(result).toBe(true)
    expect(batch).toHaveBeenCalledOnce()
  })

  it("requests turn cancellation and returns updated turn", async () => {
    const running = { ...baseRow, status: "running" }
    const cancelled = { ...baseRow, status: "cancelled", cancel_requested: 1 }
    const { db } = makeDb({ firstValues: [running, cancelled] })

    const result = await requestAgentTurnCancellation(db, "user-1", "session-1", "turn-1")
    expect(result?.cancelRequested).toBe(true)
    expect(result?.status).toBe("cancelled")
  })

  it("terminalizes a waiting turn and clears its session during cancellation", async () => {
    const waiting = { ...baseRow, status: "waiting_user", resume_token: "resume-1", resume_kind: "answer" }
    const cancelled = { ...waiting, status: "cancelled", cancel_requested: 1, resume_token: null, resume_kind: null }
    const { db, batch } = makeDb({
      firstValues: [waiting, cancelled],
      batchValues: [{ meta: { changes: 1 } }, { meta: { changes: 1 } }],
    })

    const result = await requestAgentTurnCancellation(db, "user-1", "session-1", "turn-1")
    expect(result?.status).toBe("cancelled")
    expect(result?.resumeToken).toBeUndefined()
    expect(batch).toHaveBeenCalledOnce()
  })

  it("acknowledges turn completion", async () => {
    const { db, run, prepare } = makeDb({ runValues: [{ meta: { changes: 1 } }] })

    const ack = await acknowledgeAgentTurn(db, "user-1", "session-1", "turn-1")
    expect(ack).toBe(true)
    expect(run).toHaveBeenCalledOnce()
    expect(prepare.mock.calls[0]?.[0]).toContain("status = 'completed'")
    expect(prepare.mock.calls[0]?.[0]).toContain("COALESCE(acknowledged_at, unixepoch())")
  })

  it("rejects an early acknowledgement without mutating a non-completed turn", async () => {
    const { db, run, prepare } = makeDb({
      runValues: [{ meta: { changes: 0 } }],
      firstValues: [{ ...baseRow, status: "running", acknowledged_at: null }],
    })

    const ack = await acknowledgeAgentTurn(db, "user-1", "session-1", "turn-1")

    expect(ack).toBe(false)
    expect(run).toHaveBeenCalledOnce()
    expect(prepare.mock.calls[0]?.[0]).toContain("AND status = 'completed'")
  })

  it("returns true when a completed turn was already acknowledged", async () => {
    const { db, run, prepare, first } = makeDb({
      runValues: [{ meta: { changes: 0 } }],
      firstValues: [{ ...baseRow, status: "completed", acknowledged_at: 123 }],
    })

    const ack = await acknowledgeAgentTurn(db, "user-1", "session-1", "turn-1")

    expect(ack).toBe(true)
    expect(run).toHaveBeenCalledOnce()
    expect(first).toHaveBeenCalledOnce()
    expect(prepare.mock.calls[0]?.[0]).toContain("AND acknowledged_at IS NULL")
  })

  it("queries active turn for session", async () => {
    const waiting = { ...baseRow, status: "waiting_user" }
    const { db } = makeDb({ firstValues: [waiting] })

    const active = await getActiveSessionTurn(db, "user-1", "session-1")
    expect(active?.status).toBe("waiting_user")
    expect(active?.turnId).toBe("turn-1")
  })
})

it("keeps completed but unacknowledged edits recoverable and blocks a successor", async () => {
  const { db, prepare } = makeDb({ firstValues: [{ ...baseRow, status: "completed", acknowledged_at: null }] })
  const turn = await getActiveSessionTurn(db, "user-1", "session-1")
  expect(turn?.status).toBe("completed")
  expect(prepare.mock.calls[0][0]).toContain("status = 'completed' AND acknowledged_at IS NULL")
})
