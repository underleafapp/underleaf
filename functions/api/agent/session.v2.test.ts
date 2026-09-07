import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  getSessionV3,
  upsertSessionV3,
  updateSessionProviderContextRef,
  deleteSessionV3,
  validateSessionDraft,
} from "./session"

const sessionRow = {
  user_id: "user-1",
  id: "session-1",
  draft_id: "draft-1",
  conversation_title: "My Chat",
  active_turn_id: null,
  provider_context_ref: "provider-ref-1",
  created_at: 1_700_000_000,
  updated_at: 1_700_000_000,
}

beforeEach(() => vi.clearAllMocks())

describe("V3 agent sessions", () => {
  it("validates draft association for existing sessions", async () => {
    const first = vi.fn().mockResolvedValue({ draft_id: "draft-1" })
    const db = { prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first })) })) } as unknown as D1Database

    await expect(validateSessionDraft(db, "user-1", "session-1", "draft-1")).resolves.toEqual({
      ok: true,
      draftId: "draft-1",
    })

    await expect(validateSessionDraft(db, "user-1", "session-1", "draft-2")).resolves.toEqual({
      ok: false,
      code: "SESSION_DRAFT_MISMATCH",
    })
  })

  it("returns not found for missing session draft validation", async () => {
    const first = vi.fn().mockResolvedValue(null)
    const db = { prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first })) })) } as unknown as D1Database

    await expect(validateSessionDraft(db, "user-1", "missing", "draft-1")).resolves.toEqual({
      ok: false,
      code: "SESSION_NOT_FOUND",
    })
  })

  it("retrieves session record by id", async () => {
    const first = vi.fn().mockResolvedValue(sessionRow)
    const db = { prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first })) })) } as unknown as D1Database

    const session = await getSessionV3(db, "user-1", "session-1")
    expect(session).toEqual({
      userId: "user-1",
      id: "session-1",
      draftId: "draft-1",
      conversationTitle: "My Chat",
      activeTurnId: undefined,
      providerContextRef: "provider-ref-1",
      createdAt: 1_700_000_000 * 1000,
      updatedAt: 1_700_000_000 * 1000,
    })
  })

  it("upserts session v3 record", async () => {
    const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const bind = vi.fn(() => ({ run }))
    const prepare = vi.fn(() => ({ bind }))
    const db = { prepare } as unknown as D1Database

    await upsertSessionV3(db, {
      userId: "user-1",
      sessionId: "session-1",
      draftId: "draft-1",
      conversationTitle: "New Chat",
    })

    expect(prepare).toHaveBeenCalledOnce()
    expect(bind).toHaveBeenCalledWith(
      "user-1",
      "session-1",
      "draft-1",
      "New Chat",
      null,
      null,
    )
  })

  it("updates provider context reference", async () => {
    const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const bind = vi.fn(() => ({ run }))
    const prepare = vi.fn(() => ({ bind }))
    const db = { prepare } as unknown as D1Database

    await updateSessionProviderContextRef(db, "user-1", "session-1", "ref-2")

    expect(prepare).toHaveBeenCalledOnce()
    expect(bind).toHaveBeenCalledWith("ref-2", "user-1", "session-1")
  })

  it("prevents deleting a session when an active turn exists", async () => {
    const first = vi.fn()
      .mockResolvedValueOnce(sessionRow) // getSessionV3
      .mockResolvedValueOnce({ turn_id: "turn-1", status: "running" }) // active turn check

    const db = {
      prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first })) })),
    } as unknown as D1Database

    const result = await deleteSessionV3(db, undefined, "user-1", "session-1")
    expect(result).toEqual({ ok: false, code: "SESSION_BUSY" })
  })

  it("deletes session, turns, messages, and R2 checkpoints", async () => {
    const first = vi.fn()
      .mockResolvedValueOnce(sessionRow) // getSessionV3
      .mockResolvedValueOnce(null) // active turn check (none)
    const all = vi.fn().mockResolvedValue({ results: [{ r2_checkpoint_key: "r2-cp-1" }] })
    const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const batch = vi.fn().mockResolvedValue([])

    const db = {
      prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first, all, run })) })),
      batch,
    } as unknown as D1Database

    const bucket = {
      delete: vi.fn().mockResolvedValue(undefined),
    } as unknown as R2Bucket

    const result = await deleteSessionV3(db, bucket, "user-1", "session-1")
    expect(result).toEqual({ ok: true })
    expect(bucket.delete).toHaveBeenCalledWith("r2-cp-1")
    expect(bucket.delete).toHaveBeenCalledWith("provider-ref-1")
    expect(batch).toHaveBeenCalledOnce()
  })
})
