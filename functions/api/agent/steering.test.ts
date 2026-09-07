// @vitest-environment node
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, expect, it, beforeEach } from "vitest"
import {
  createTurnSteer,
  claimPendingSteers,
  markSteersApplied,
  getUncommittedSteers,
  hasPendingSteers,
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
})
