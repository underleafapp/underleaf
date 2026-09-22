// @vitest-environment node
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, expect, it, beforeEach } from "vitest"
import {
  createTurnSteer,
  claimPendingSteers,
  persistClaimedSteersAndMarkApplied,
  markSteersApplied,
  getUncommittedSteers,
  hasPendingSteers,
  reclaimExpiredSteerClaims,
  withdrawUnappliedSteers,
} from "./steering"

function createTestD1() {
  const sqlite = new DatabaseSync(":memory:")
  const root = process.cwd()
  const schema = readFileSync(join(root, "schema.sql"), "utf8")
  sqlite.exec(schema)

  const d1 = {
    prepare(sql: string) {
      return {
        bind(...params: unknown[]) {
          return {
            async first<T = unknown>(colName?: string): Promise<T | null> {
              const stmt = sqlite.prepare(sql)
              const row = stmt.get(...(params as any[])) as any
              if (!row) return null
              if (colName) return (row[colName] ?? null) as T
              return row as T
            },
            async all<T = unknown>(): Promise<{ results: T[] }> {
              const stmt = sqlite.prepare(sql)
              const results = stmt.all(...(params as any[])) as T[]
              return { results }
            },
            async run(): Promise<{ meta: { changes: number } }> {
              const stmt = sqlite.prepare(sql)
              const res = stmt.run(...(params as any[])) as any
              return { meta: { changes: Number(res?.changes ?? 0) } }
            },
          }
        },
      }
    },
    async batch(statements: any[]): Promise<any[]> {
      sqlite.exec("BEGIN TRANSACTION")
      try {
        const results = []
        for (const s of statements) {
          results.push(await s.run())
        }
        sqlite.exec("COMMIT")
        return results
      } catch (err) {
        sqlite.exec("ROLLBACK")
        throw err
      }
    },
  } as unknown as D1Database

  return { sqlite, d1 }
}

describe("chat turn steering repository", () => {
  let d1: D1Database
  let sqlite: DatabaseSync
  const userId = "user-steer"
  const sessionId = "session-steer"
  const turnId = "turn-active"
  const draftId = "draft-steer"

  let uuidCounter = 0

  beforeEach(() => {
    uuidCounter = 0
    crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++uuidCounter).padStart(12, "0")}` as `${string}-${string}-${string}-${string}-${string}`

    const testDb = createTestD1()
    d1 = testDb.d1
    sqlite = testDb.sqlite

    // Seed session
    sqlite.prepare(
      `INSERT INTO chat_sessions_v3 (id, user_id, draft_id, conversation_title, queue_revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, 1000, 1000)`,
    ).run(sessionId, userId, draftId, "Steer Session")

    // Seed running turn
    sqlite.prepare(
      `INSERT INTO chat_turns_v3 (
         turn_id, user_id, session_id, draft_id, status, input_hash,
         base_draft_version, base_draft_digest, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'running', 'hash1', 1, 'digest1', 1000, 1000)`,
    ).run(turnId, userId, sessionId, draftId)
  })

  it("accepts steering instructions for active turns and rejects when terminal", async () => {
    const res1 = await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-1",
      input: "Please make headings blue",
    })

    expect(res1.ok).toBe(true)
    if (res1.ok) {
      expect(res1.steer.status).toBe("accepted")
      expect(res1.steer.input).toBe("Please make headings blue")
    }

    // Check hasPendingSteers
    const hasPending = await hasPendingSteers(d1, userId, sessionId, turnId)
    expect(hasPending).toBe(true)

    // Idempotency: submitting same clientMessageId returns existing
    const resDupe = await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-1",
      input: "Different text with duplicate clientMessageId",
    })
    expect(resDupe.ok).toBe(true)
    if (resDupe.ok) {
      expect(resDupe.steer.input).toBe("Please make headings blue")
    }

    // Mark turn completed
    sqlite.prepare(
      `UPDATE chat_turns_v3 SET status = 'completed', updated_at = 2000 WHERE user_id = ? AND turn_id = ?`,
    ).run(userId, turnId)

    // Steering terminal turn must reject with TURN_ALREADY_TERMINAL
    const resTerminal = await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-late",
      input: "Late steering instruction",
    })

    expect(resTerminal.ok).toBe(false)
    if (!resTerminal.ok) {
      expect(resTerminal.reason).toBe("turn_already_terminal")
      expect(resTerminal.input).toBe("Late steering instruction")
    }
  })

  it("claims pending steers in FIFO order and marks them applied", async () => {
    await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-fifo-1",
      input: "First instruction",
    })

    await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-fifo-2",
      input: "Second instruction",
    })

    const claimed = await claimPendingSteers(d1, userId, sessionId, turnId)
    expect(claimed).toHaveLength(2)
    expect(claimed[0].input).toBe("First instruction")
    expect(claimed[0].status).toBe("claimed")
    expect(claimed[1].input).toBe("Second instruction")
    expect(claimed[1].status).toBe("claimed")

    // Once claimed, hasPendingSteers is false (no more 'accepted' steers)
    const hasPending = await hasPendingSteers(d1, userId, sessionId, turnId)
    expect(hasPending).toBe(false)

    // But they are still uncommitted (recoverable if turn crashes before applying)
    const uncommittedBefore = await getUncommittedSteers(d1, userId, sessionId, turnId)
    expect(uncommittedBefore).toHaveLength(2)

    // Mark applied
    await markSteersApplied(d1, userId, sessionId, turnId, claimed.map((s) => s.id))

    const uncommittedAfter = await getUncommittedSteers(d1, userId, sessionId, turnId)
    expect(uncommittedAfter).toHaveLength(0)
  })

  it("returns a steer to only one concurrent claimant", async () => {
    await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-race",
      input: "Claim this once",
    })

    const [first, second] = await Promise.all([
      claimPendingSteers(d1, userId, sessionId, turnId),
      claimPendingSteers(d1, userId, sessionId, turnId),
    ])
    expect(first.length + second.length).toBe(1)
  })

  it("commits steer transcripts and applied state atomically", async () => {
    await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-atomic",
      input: "Keep the title concise",
    })
    const claimed = await claimPendingSteers(d1, userId, sessionId, turnId)
    await persistClaimedSteersAndMarkApplied(d1, userId, sessionId, turnId, claimed)

    const message = sqlite.prepare(
      "SELECT id, content, role FROM chat_messages_v3 WHERE user_id = ? AND turn_id = ?",
    ).get(userId, turnId) as { id: string; content: string; role: string }
    expect(message).toMatchObject({ id: claimed[0].id, content: "Keep the title concise", role: "user" })

    const steer = sqlite.prepare(
      "SELECT status FROM chat_turn_steers_v3 WHERE user_id = ? AND id = ?",
    ).get(userId, claimed[0].id) as { status: string }
    expect(steer.status).toBe("applied")
  })

  it("does not mark claimed steers applied when transcript persistence fails", async () => {
    await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-atomic-failure",
      input: "This should remain retryable",
    })
    const claimed = await claimPendingSteers(d1, userId, sessionId, turnId)
    sqlite.prepare(
      "INSERT INTO chat_messages_v3 (user_id, id, session_id, turn_id, sequence, role, display_kind, content) VALUES (?, ?, ?, ?, 1, 'user', 'text', 'existing')",
    ).run(userId, claimed[0].id, sessionId, turnId)

    await expect(persistClaimedSteersAndMarkApplied(d1, userId, sessionId, turnId, claimed)).rejects.toThrow()
    const steer = sqlite.prepare(
      "SELECT status FROM chat_turn_steers_v3 WHERE user_id = ? AND id = ?",
    ).get(userId, claimed[0].id) as { status: string }
    expect(steer.status).toBe("claimed")
  })

  it("rejects steering instruction when turn has cancel_requested = 1", async () => {
    // Mark cancellation requested on the running turn
    sqlite.prepare(
      `UPDATE chat_turns_v3 SET cancel_requested = 1, cancel_requested_at = unixepoch() WHERE user_id = ? AND turn_id = ?`,
    ).run(userId, turnId)

    const res = await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-cancelling",
      input: "Should be rejected because turn is cancelling",
    })

    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.reason).toBe("turn_already_terminal")
      expect(res.input).toBe("Should be rejected because turn is cancelling")
    }
  })

  it("recovers claimed steers after worker crash via claim lease timeout", async () => {
    await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-crash-1",
      input: "Instruction before worker crash",
    })

    // Worker 1 claims steer
    const claimed = await claimPendingSteers(d1, userId, sessionId, turnId)
    expect(claimed).toHaveLength(1)
    expect(claimed[0].status).toBe("claimed")

    // Immediately after claiming, no pending steers are visible to active workers
    expect(await hasPendingSteers(d1, userId, sessionId, turnId)).toBe(false)

    // Simulate worker crash and time passing: set claimed_at to 40 seconds ago
    sqlite.prepare(
      `UPDATE chat_turn_steers_v3 SET claimed_at = unixepoch() - 40 WHERE user_id = ? AND id = ?`,
    ).run(userId, claimed[0].id)

    // Worker 2 starts up: hasPendingSteers detects expired claim and reclaims it
    const hasPendingAfterCrash = await hasPendingSteers(d1, userId, sessionId, turnId)
    expect(hasPendingAfterCrash).toBe(true)

    // Worker 2 claims the recovered steer
    const recovered = await claimPendingSteers(d1, userId, sessionId, turnId)
    expect(recovered).toHaveLength(1)
    expect(recovered[0].id).toBe(claimed[0].id)
    expect(recovered[0].input).toBe("Instruction before worker crash")
  })

  it("withdraws unapplied steers upon turn cancellation or failure", async () => {
    await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-withdraw-1",
      input: "Unapplied steer 1",
    })

    await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-withdraw-2",
      input: "Unapplied steer 2",
    })

    // Claim one, leave one accepted
    await claimPendingSteers(d1, userId, sessionId, turnId)

    await createTurnSteer(d1, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: "st-withdraw-3",
      input: "Unapplied steer 3",
    })

    const withdrawnCount = await withdrawUnappliedSteers(d1, userId, sessionId, turnId, "Turn was cancelled")
    expect(withdrawnCount).toBe(3)

    const uncommitted = await getUncommittedSteers(d1, userId, sessionId, turnId)
    expect(uncommitted).toHaveLength(0)
  })
})
