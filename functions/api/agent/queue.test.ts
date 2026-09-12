// @vitest-environment node
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, expect, it, beforeEach } from "vitest"
import {
  enqueueSubmission,
  updateQueuedSubmission,
  removeQueuedSubmission,
  restoreQueuedSubmission,
  reorderQueueSubmissions,
  claimAndPromoteQueuedSubmission,
  listQueuedSubmissions,
} from "./queue"
import { restorePromotedQueuedSubmission } from "./queue-recovery"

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

describe("chat queue repository", () => {
  let d1: D1Database
  let sqlite: DatabaseSync
  const userId = "user-test"
  const sessionId = "session-test"
  const draftId = "draft-test"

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
    ).run(sessionId, userId, draftId, "Test Session")
  })

  it("enqueues submissions in sequential position and increments queue_revision", async () => {
    const res1 = await enqueueSubmission(d1, {
      userId,
      sessionId,
      clientMessageId: "cm-1",
      message: "First queued prompt",
    })

    expect(res1.submission).toBeDefined()
    expect(res1.submission.position).toBe(0)
    expect(res1.submission.status).toBe("pending")
    expect(res1.queueRevision).toBe(1)

    const res2 = await enqueueSubmission(d1, {
      userId,
      sessionId,
      clientMessageId: "cm-2",
      message: "Second queued prompt",
    })

    expect(res2.submission).toBeDefined()
    expect(res2.submission.position).toBe(1)
    expect(res2.queueRevision).toBe(2)

    // Idempotency: re-enqueuing same clientMessageId returns existing
    const resDupe = await enqueueSubmission(d1, {
      userId,
      sessionId,
      clientMessageId: "cm-1",
      message: "Updated text should not overwrite existing on dupe clientMessageId",
    })

    expect(resDupe.submission).toBeDefined()
    expect(resDupe.submission.id).toBe(res1.submission.id)
    expect(resDupe.submission.message).toBe("First queued prompt")

    const list = await listQueuedSubmissions(d1, userId, sessionId)
    expect(list.submissions).toHaveLength(2)
    expect(list.submissions[0].message).toBe("First queued prompt")
    expect(list.submissions[1].message).toBe("Second queued prompt")
  })

  it("updates, removes, and restores submissions", async () => {
    const { submission } = await enqueueSubmission(d1, {
      userId,
      sessionId,
      clientMessageId: "cm-update",
      message: "Initial prompt",
    })

    const updated = await updateQueuedSubmission(d1, {
      userId,
      sessionId,
      submissionId: submission.id,
      message: "Edited prompt",
    })
    expect(updated?.submission.message).toBe("Edited prompt")

    // Remove
    const rem = await removeQueuedSubmission(d1, userId, sessionId, submission.id)
    expect(rem.ok).toBe(true)

    // List should no longer include removed
    const listAfterRemove = await listQueuedSubmissions(d1, userId, sessionId)
    expect(listAfterRemove.submissions).toHaveLength(0)

    // Restore (undo)
    const restored = await restoreQueuedSubmission(d1, userId, sessionId, submission.id)
    expect(restored).not.toBeNull()
    expect(restored?.submission.status).toBe("pending")

    const listAfterRestore = await listQueuedSubmissions(d1, userId, sessionId)
    expect(listAfterRestore.submissions).toHaveLength(1)
    expect(listAfterRestore.submissions[0].message).toBe("Edited prompt")
  })

  it("reorders submissions with expectedQueueRevision guard", async () => {
    const s1 = await enqueueSubmission(d1, { userId, sessionId, clientMessageId: "c-1", message: "Prompt 1" })
    const s2 = await enqueueSubmission(d1, { userId, sessionId, clientMessageId: "c-2", message: "Prompt 2" })
    const s3 = await enqueueSubmission(d1, { userId, sessionId, clientMessageId: "c-3", message: "Prompt 3" })

    const currentRevision = s3.queueRevision

    // Stale revision reorder must fail
    const staleReorder = await reorderQueueSubmissions(d1, {
      userId,
      sessionId,
      expectedQueueRevision: currentRevision - 1,
      orderedSubmissionIds: [s3.submission.id, s1.submission.id, s2.submission.id],
    })
    expect(staleReorder.ok).toBe(false)
    if (!staleReorder.ok) {
      expect(staleReorder.reason).toBe("revision_mismatch")
    }

    // Matching revision succeeds
    const okReorder = await reorderQueueSubmissions(d1, {
      userId,
      sessionId,
      expectedQueueRevision: currentRevision,
      orderedSubmissionIds: [s3.submission.id, s1.submission.id, s2.submission.id],
    })
    expect(okReorder.ok).toBe(true)

    const list = await listQueuedSubmissions(d1, userId, sessionId)
    expect(list.submissions[0].id).toBe(s3.submission.id)
    expect(list.submissions[1].id).toBe(s1.submission.id)
    expect(list.submissions[2].id).toBe(s2.submission.id)
  })

  it("rejects reordering with duplicate, omitted, or foreign IDs as invalid_ids", async () => {
    const s1 = await enqueueSubmission(d1, { userId, sessionId, clientMessageId: "c-1", message: "Prompt 1" })
    const s2 = await enqueueSubmission(d1, { userId, sessionId, clientMessageId: "c-2", message: "Prompt 2" })
    const s3 = await enqueueSubmission(d1, { userId, sessionId, clientMessageId: "c-3", message: "Prompt 3" })
    const currentRevision = s3.queueRevision

    // Duplicate IDs
    const duplicateRes = await reorderQueueSubmissions(d1, {
      userId,
      sessionId,
      expectedQueueRevision: currentRevision,
      orderedSubmissionIds: [s1.submission.id, s1.submission.id, s2.submission.id],
    })
    expect(duplicateRes).toEqual({ ok: false, reason: "invalid_ids" })

    // Omitted ID (s3 omitted)
    const omittedRes = await reorderQueueSubmissions(d1, {
      userId,
      sessionId,
      expectedQueueRevision: currentRevision,
      orderedSubmissionIds: [s1.submission.id, s2.submission.id],
    })
    expect(omittedRes).toEqual({ ok: false, reason: "invalid_ids" })

    // Foreign ID
    const foreignRes = await reorderQueueSubmissions(d1, {
      userId,
      sessionId,
      expectedQueueRevision: currentRevision,
      orderedSubmissionIds: [s1.submission.id, s2.submission.id, "nonexistent-id"],
    })
    expect(foreignRes).toEqual({ ok: false, reason: "invalid_ids" })
  })

  it("fails CAS if queue_revision changes concurrently and leaves positions unchanged", async () => {
    const s1 = await enqueueSubmission(d1, { userId, sessionId, clientMessageId: "c-1", message: "Prompt 1" })
    const s2 = await enqueueSubmission(d1, { userId, sessionId, clientMessageId: "c-2", message: "Prompt 2" })
    const currentRevision = s2.queueRevision

    // Simulate concurrent revision bump directly in DB behind reorder's back
    sqlite.prepare("UPDATE chat_sessions_v3 SET queue_revision = queue_revision + 1 WHERE id = ?").run(sessionId)

    const reorderRes = await reorderQueueSubmissions(d1, {
      userId,
      sessionId,
      expectedQueueRevision: currentRevision,
      orderedSubmissionIds: [s2.submission.id, s1.submission.id],
    })
    expect(reorderRes).toEqual({ ok: false, reason: "revision_mismatch" })

    // Positions should remain unchanged (s1 at 0, s2 at 1)
    const list = await listQueuedSubmissions(d1, userId, sessionId)
    expect(list.submissions[0].id).toBe(s1.submission.id)
    expect(list.submissions[1].id).toBe(s2.submission.id)
  })

  it("claims and promotes queued submission atomically", async () => {
    const s1 = await enqueueSubmission(d1, {
      userId,
      sessionId,
      clientMessageId: "c-promote",
      message: "Promote me to turn",
    })

    const promoteRes = await claimAndPromoteQueuedSubmission(d1, {
      userId,
      sessionId,
      draftId,
      submissionId: s1.submission.id,
      savedDraftVersion: 5,
      baseDigest: "abcd1234",
    })

    expect(promoteRes.ok).toBe(true)
    if (promoteRes.ok) {
      expect(promoteRes.turn.status).toBe("queued")
      expect(promoteRes.turn.sourceQueueId).toBe(s1.submission.id)
      expect(promoteRes.turn.userPrompt).toBe("Promote me to turn")
      expect(promoteRes.turn.baseDraftVersion).toBe(5)
      expect(promoteRes.turn.baseDraftDigest).toBe("abcd1234")
    }

    // Queue list should now show 0 pending items
    const list = await listQueuedSubmissions(d1, userId, sessionId)
    expect(list.submissions).toHaveLength(0)

    // Attempting to promote another while active turn exists must reject with session_busy
    const s2 = await enqueueSubmission(d1, {
      userId,
      sessionId,
      clientMessageId: "c-busy",
      message: "Wait my turn",
    })

    const busyRes = await claimAndPromoteQueuedSubmission(d1, {
      userId,
      sessionId,
      draftId,
      submissionId: s2.submission.id,
      savedDraftVersion: 5,
      baseDigest: "abcd1234",
    })
    expect(busyRes.ok).toBe(false)
    if (!busyRes.ok) {
      expect(busyRes.reason).toBe("session_busy")
    }
  })

  it("restores a promoted submission after turn startup failure", async () => {
    const queued = await enqueueSubmission(d1, {
      userId,
      sessionId,
      clientMessageId: "c-restore-promoted",
      message: "Retryable startup failure",
    })
    const promoted = await claimAndPromoteQueuedSubmission(d1, {
      userId,
      sessionId,
      draftId,
      submissionId: queued.submission.id,
      savedDraftVersion: 1,
      baseDigest: "abcd1234",
    })
    expect(promoted.ok).toBe(true)
    if (!promoted.ok) return

    const restored = await restorePromotedQueuedSubmission(
      d1,
      userId,
      sessionId,
      queued.submission.id,
      promoted.turn.turnId,
    )
    expect(restored).toBe(true)

    const list = await listQueuedSubmissions(d1, userId, sessionId)
    expect(list.submissions).toHaveLength(1)
    expect(list.submissions[0]).toMatchObject({
      id: queued.submission.id,
      status: "pending",
    })
    const row = sqlite.prepare(
      "SELECT status, promoted_turn_id FROM chat_queued_submissions_v3 WHERE user_id = ? AND id = ?",
    ).get(userId, queued.submission.id) as { status: string; promoted_turn_id: string | null }
    expect(row).toEqual({ status: "pending", promoted_turn_id: null })
  })
})
