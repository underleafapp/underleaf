// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { claimContinuation, commitContinuationClaim, createSession, loadSession, releaseContinuationClaim, saveSession, pruneSessions } from "./session"
import type { Session } from "./types"

beforeEach(() => {
  vi.restoreAllMocks()
  let counter = 0
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => `sess-uuid-${++counter}`)
})

function mockDb() {
  const firstMock = vi.fn()
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const allMock = vi.fn()
  const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: runMock, all: allMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    db: { prepare: prepareMock } as unknown as D1Database,
    firstMock, runMock, bindMock, prepareMock, allMock,
  }
}

const extractCleanTitle = (msg?: string) => {
  if (!msg?.trim()) return "Untitled Chat"
  return msg.trim().slice(0, 50)
}

const mockLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as any

describe("createSession", () => {
  it("creates a session with default values", () => {
    const session = createSession({}, extractCleanTitle)
    expect(session.id).toBeTruthy()
    expect(session.messages).toEqual([])
    expect(session.blocks).toEqual([])
    expect(session.title).toBe("New Chat")
    expect(session.pdfOptions).toEqual({})
    expect(session.status).toBe("active")
    expect(session.compilationFixCount).toBe(0)
    expect(session.blocksVersion).toBe(0)
  })

  it("creates session with provided blocks", () => {
    const blocks = [{ id: "b1", type: "section", data: { heading: "H", content: "C" } }]
    const session = createSession({ blocks }, extractCleanTitle)
    expect(session.blocks).toEqual(blocks)
    expect(session.blocksVersion).toBeGreaterThan(0)
  })

  it("creates session with draftId", () => {
    const session = createSession({ draftId: "draft_1" }, extractCleanTitle)
    expect(session.draftId).toBe("draft_1")
  })

  it("creates session with pdfOptions and blockDefaults", () => {
    const session = createSession({
      pdfOptions: { pageNumbers: false },
      blockDefaults: { section: { heading: "Default" } },
    }, extractCleanTitle)
    expect(session.pdfOptions).toEqual({ pageNumbers: false })
    expect(session.blockDefaults).toEqual({ section: { heading: "Default" } })
  })

  it("extracts title from body.title", () => {
    const session = createSession({ title: "My Title" }, extractCleanTitle)
    expect(session.title).toBe("My Title")
  })

  it("extracts title from blocks when body has no title", () => {
    const session = createSession({ blocks: [{ id: "b1", type: "section", data: {} }] }, extractCleanTitle)
    expect(session.title).toBe("Document")
  })
})

describe("loadSession", () => {
  it("returns null when session not found", async () => {
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue(null)
    const result = await loadSession(db, "user1", "sess_1", {}, extractCleanTitle)
    expect(result).toBeNull()
  })

  it("loads a valid session from DB", async () => {
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue({
      id: "sess_1",
      user_id: "user1",
      draft_id: "draft_1",
      title: "My Session",
      messages: JSON.stringify([{ role: "user", content: "hi" }]),
      blocks: JSON.stringify([{ id: "b1", type: "section", data: {} }]),
      pdf_options: JSON.stringify({ pageNumbers: true }),
      block_defaults: null,
      status: "active",
      updated_at: 1700000000,
    })
    const session = await loadSession(db, "user1", "sess_1", {}, extractCleanTitle)
    expect(session).not.toBeNull()
    expect(session!.id).toBe("sess_1")
    expect(session!.title).toBe("My Session")
    expect(session!.messages).toHaveLength(1)
    expect(session!.blocks).toHaveLength(1)
    expect(session!.blocksVersion).toBeGreaterThan(0)
    expect(session!.pdfOptions).toEqual({ pageNumbers: true })
    expect(session!.status).toBe("active")
    expect(session!.draftId).toBe("draft_1")
  })

  it("assigns draftId from body when session has none", async () => {
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue({
      id: "sess_1", user_id: "user1", draft_id: null,
      title: "T", messages: "[]", blocks: "[]", pdf_options: "{}",
      status: "active", updated_at: 1700000000,
    })
    const session = await loadSession(db, "user1", "sess_1", { draftId: "new_draft" }, extractCleanTitle)
    expect(session!.draftId).toBe("new_draft")
  })

  it("detects stale blocks and uses server version", async () => {
    const serverBlocks = [{ id: "b1", type: "section", data: { heading: "Server" } }]
    const clientBlocks = [{ id: "b2", type: "code", data: { language: "py", code: "" } }]
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue({
      id: "sess_1", user_id: "user1", draft_id: null,
      title: "T", messages: JSON.stringify([{ role: "user", content: "first" }, { role: "assistant", content: "hello" }]),
      blocks: JSON.stringify(serverBlocks), pdf_options: "{}",
      status: "active", updated_at: 1700000000,
    })
    const session = await loadSession(db, "user1", "sess_1", { blocks: clientBlocks }, extractCleanTitle)
    // Server blocks should be preserved (block version differs and has messages)
    expect(session!.blocks).toEqual(serverBlocks)
  })

  it("accepts client blocks when version matches", async () => {
    const blocks = [{ id: "b1", type: "section", data: { heading: "H" } }]
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue({
      id: "sess_1", user_id: "user1", draft_id: null,
      title: "T", messages: JSON.stringify([]),
      blocks: JSON.stringify(blocks), pdf_options: "{}",
      status: "active", updated_at: 1700000000,
    })
    const session = await loadSession(db, "user1", "sess_1", { blocks }, extractCleanTitle)
    // Client blocks should be used since version matches (or no messages for staleness detection)
    expect(session!.blocks).toEqual(blocks)
  })

  it("accepts client blocks when messages length <= 1", async () => {
    const serverBlocks = [{ id: "b1", type: "section", data: { heading: "Server" } }]
    const clientBlocks = [{ id: "b2", type: "code", data: { language: "py", code: "" } }]
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue({
      id: "sess_1", user_id: "user1", draft_id: null,
      title: "T", messages: JSON.stringify([{ role: "user", content: "first" }]),
      blocks: JSON.stringify(serverBlocks), pdf_options: "{}",
      status: "active", updated_at: 1700000000,
    })
    const session = await loadSession(db, "user1", "sess_1", { blocks: clientBlocks }, extractCleanTitle)
    // With messages.length === 1, we're in initial state — accept client blocks
    expect(session!.blocks).toEqual(clientBlocks)
  })

  it("updates title from message when session title is default", async () => {
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue({
      id: "sess_1", user_id: "user1", draft_id: null,
      title: "Untitled Document", messages: JSON.stringify([]),
      blocks: "[]", pdf_options: "{}",
      status: "active", updated_at: 1700000000,
    })
    const session = await loadSession(db, "user1", "sess_1", { message: "Create a report" }, extractCleanTitle)
    expect(session!.title).toBe("Create a report")
  })

  it("does not update title for SYSTEM messages", async () => {
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue({
      id: "sess_1", user_id: "user1", draft_id: null,
      title: "Untitled Document", messages: JSON.stringify([]),
      blocks: "[]", pdf_options: "{}",
      status: "active", updated_at: 1700000000,
    })
    const session = await loadSession(db, "user1", "sess_1", { message: "SYSTEM: some note" }, extractCleanTitle)
    // Title should stay as "Untitled Document" since SYSTEM messages don't trigger updates
    expect(session!.title).toBe("Untitled Document")
  })
})

describe("saveSession", () => {
  it("persists session to DB", async () => {
    const { db, prepareMock } = mockDb()
    const session: Session = {
      id: "sess_1", messages: [], blocks: [], blocksVersion: 0,
      title: "Test", pdfOptions: {}, status: "active",
      updatedAt: Date.now(), compilationFixCount: 0,
    }
    await saveSession(db, "user1", session, mockLogger)
    expect(prepareMock).toHaveBeenCalled()
    expect(mockLogger.error).not.toHaveBeenCalled()
  })

  it("persists image references without hydrated image data", async () => {
    const { db, bindMock } = mockDb()
    const session: Session = {
      id: "sess_1",
      messages: [{
        role: "user",
        content: [
          { type: "text", text: "What is this?" },
          { type: "image_data", url: "/api/uploads/img-1", data: "data:image/png;base64,SECRET", contentType: "image/png", filename: "image.png" },
        ],
      }],
      blocks: [], blocksVersion: 0, title: "Test", pdfOptions: {}, status: "active",
      updatedAt: Date.now(),
    }
    await saveSession(db, "user1", session, mockLogger)
    const serialized = bindMock.mock.calls[0]?.[4]
    expect(serialized).toContain("image_ref")
    expect(serialized).not.toContain("SECRET")
  })

  it("handles DB errors gracefully", async () => {
    const { db, runMock } = mockDb()
    runMock.mockRejectedValue(new Error("DB error"))
    const session: Session = {
      id: "sess_1", messages: [], blocks: [], blocksVersion: 0,
      title: "Test", pdfOptions: {}, status: "active",
      updatedAt: Date.now(), compilationFixCount: 0,
    }
    await expect(saveSession(db, "user1", session, mockLogger)).resolves.toBe(false)
    expect(mockLogger.error).toHaveBeenCalled()
  })

  it("returns true when session persistence succeeds", async () => {
    const { db } = mockDb()
    const session: Session = {
      id: "sess_1", messages: [], blocks: [], blocksVersion: 0,
      title: "Test", pdfOptions: {}, status: "waiting",
      updatedAt: Date.now(), compilationFixCount: 0,
      agentContinuationToken: "token-1",
      agentContinuationReason: "step_limit",
      agentContinuationExpiresAt: Date.now() + 60_000,
    }
    await expect(saveSession(db, "user1", session, mockLogger)).resolves.toBe(true)
  })

  it("claims, commits, and releases a continuation through guarded updates", async () => {
    const { db, runMock } = mockDb()
    runMock.mockResolvedValueOnce({ meta: { changes: 1 } })
    await expect(claimContinuation(db, "user1", "sess_1", "token-1")).resolves.toEqual(expect.any(String))

    runMock.mockResolvedValueOnce({ meta: { changes: 1 } })
    await expect(commitContinuationClaim(db, "user1", "sess_1", "claim-1")).resolves.toBe(true)

    runMock.mockResolvedValueOnce({ meta: { changes: 1 } })
    await expect(releaseContinuationClaim(db, "user1", "sess_1", "claim-1")).resolves.toBe(true)
  })

  it("serializes blockDefaults when present", async () => {
    const { db } = mockDb()
    const session: Session = {
      id: "sess_1", messages: [], blocks: [], blocksVersion: 0,
      title: "Test", pdfOptions: {},
      blockDefaults: { section: { heading: "Default" } },
      status: "active", updatedAt: Date.now(), compilationFixCount: 0,
    }
    await saveSession(db, "user1", session, mockLogger)
    expect(mockLogger.error).not.toHaveBeenCalled()
  })

  it("serializes draftId when present", async () => {
    const { db } = mockDb()
    const session: Session = {
      id: "sess_1", draftId: "draft_1", messages: [],
      blocks: [], blocksVersion: 0,
      title: "Test", pdfOptions: {}, status: "active",
      updatedAt: Date.now(), compilationFixCount: 0,
    }
    await saveSession(db, "user1", session, mockLogger)
    expect(mockLogger.error).not.toHaveBeenCalled()
  })
})

describe("pruneSessions", () => {
  it("does nothing when sessions within limit", async () => {
    const { db, allMock, runMock } = mockDb()
    allMock.mockResolvedValue({ results: [{ id: "s1" }, { id: "s2" }] })
    await pruneSessions(db, "user1", "free")
    expect(runMock).not.toHaveBeenCalled()
  })

  it("deletes oldest sessions when over limit", async () => {
    const { db, allMock, runMock } = mockDb()
    const results = Array.from({ length: 35 }, (_, i) => ({ id: `s${i}` }))
    allMock.mockResolvedValue({ results })
    await pruneSessions(db, "user1", "free")
    expect(runMock).toHaveBeenCalled()
  })

  it("does nothing for premium users within the 500-session cap", async () => {
    const { db, allMock, runMock } = mockDb()
    allMock.mockResolvedValue({ results: Array.from({ length: 300 }, (_, i) => ({ id: `s${i}` })) })
    await pruneSessions(db, "user1", "premium")
    expect(runMock).not.toHaveBeenCalled()
  })

  it("deletes oldest sessions for premium users over 500", async () => {
    const { db, allMock, runMock } = mockDb()
    const results = Array.from({ length: 505 }, (_, i) => ({ id: `s${i}` }))
    allMock.mockResolvedValue({ results })
    await pruneSessions(db, "user1", "premium")
    expect(runMock).toHaveBeenCalled()
  })

  it("does nothing when DB query returns empty results", async () => {
    const { db, allMock, runMock } = mockDb()
    allMock.mockResolvedValue({ results: [] })
    await pruneSessions(db, "user1", "free")
    expect(runMock).not.toHaveBeenCalled()
  })
})
