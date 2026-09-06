import { beforeEach, describe, expect, it, vi } from "vitest"
import { createSession, loadSession, saveSession, validateSessionDraft } from "./session"

const row = {
  id: "session-1",
  draft_id: "draft-1",
  messages: "[]",
  content: JSON.stringify([{ id: "node-1", type: "p", children: [{ text: "Hello" }] }]),
  title: "Old title",
  publishing: JSON.stringify({ pageNumbers: true }),
  variables: JSON.stringify([{ key: "name", value: "Ada" }]),
  status: "active",
  updated_at: 1_700_000_000,
  document_revision: 4,
  document_cloud_version: 9,
  document_digest: "old-digest",
  turn_index: 2,
}

function makeDb() {
  const first = vi.fn().mockResolvedValue(row)
  return { prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first })) })) } as unknown as D1Database
}

beforeEach(() => vi.clearAllMocks())

describe("V2 agent sessions", () => {
  it("creates sessions with document metadata and turn base", () => {
    const session = createSession({
      draftId: "draft-1",
      title: "Current title",
      content: [{ id: "node-1", type: "p", children: [{ text: "Hello" }] }],
      publishing: { footer: true },
      variables: [{ key: "name", value: "Ada" }],
      documentRevision: 7,
      documentCloudVersion: 10,
      documentDigest: "digest-1",
    }, (message) => message || "Untitled")

    expect(session.title).toBe("Current title")
    expect(session.variables).toEqual([{ key: "name", value: "Ada" }])
    expect(session.documentRevision).toBe(7)
    expect(session.documentCloudVersion).toBe(10)
    expect(session.documentDigest).toBe("digest-1")
  })

  it("syncs the current document metadata for fresh turns, including compilation diagnostics, but not a continuation", async () => {
    const db = makeDb()
    const manual = await loadSession(db, "user-1", "session-1", {
      title: "Current title",
      content: row.content ? JSON.parse(row.content) : [],
      publishing: { footer: true },
      variables: [{ key: "name", value: "Grace" }],
      documentRevision: 8,
      documentCloudVersion: 10,
      documentDigest: "current-digest",
      message: "Please edit this document",
    }, (message) => message || "Untitled")
    expect(manual?.title).toBe("Current title")
    expect(manual?.variables).toEqual([{ key: "name", value: "Grace" }])
    expect(manual?.documentDigest).toBe("current-digest")

    const system = await loadSession(db, "user-1", "session-1", {
      title: "Compiled title",
      content: [{ id: "node-2", type: "p", children: [{ text: "Compiled" }] }],
      publishing: { footer: false },
      variables: [{ key: "name", value: "Lin" }],
      documentRevision: 12,
      documentCloudVersion: 14,
      documentDigest: "compiled-digest",
      message: "SYSTEM: COMPILATION DIAGNOSIS\nInvalid page setting",
    }, (message) => message || "Untitled")
    expect(system?.title).toBe("Compiled title")
    expect(system?.content).toEqual([{ id: "node-2", type: "p", children: [{ text: "Compiled" }] }])
    expect(system?.variables).toEqual([{ key: "name", value: "Lin" }])
    expect(system?.documentRevision).toBe(12)
    expect(system?.documentCloudVersion).toBe(14)
    expect(system?.documentDigest).toBe("compiled-digest")

    const continuation = await loadSession(db, "user-1", "session-1", {
      continuationToken: "token",
      title: "Should not replace",
      documentDigest: "continuation-digest",
    }, (message) => message || "Untitled")
    expect(continuation?.title).toBe("Old title")
    expect(continuation?.variables).toEqual([{ key: "name", value: "Ada" }])
    expect(continuation?.documentDigest).toBe("old-digest")
  })

  it("persists variables and turn-base fields without truncating valid content", async () => {
    const bind = vi.fn(() => ({ run: vi.fn().mockResolvedValue({}) }))
    const db = { prepare: vi.fn(() => ({ bind })) } as unknown as D1Database
    const session = createSession({
      draftId: "draft-1",
      title: "Current title",
      content: [{ id: "node-1", type: "p", children: [{ text: "Hello" }] }],
      variables: [{ key: "name", value: "Ada" }],
      documentRevision: 8,
      documentCloudVersion: 10,
      documentDigest: "current-digest",
    }, (message) => message || "Untitled")
    const saved = await saveSession(db, "user-1", session, { error: vi.fn() } as any)
    expect(saved).toBe(true)
    expect(bind.mock.calls[0]?.[7]).toBe(JSON.stringify([{ key: "name", value: "Ada" }]))
    expect(bind.mock.calls[0]?.[8]).toBe(8)
    expect(bind.mock.calls[0]?.[10]).toBe("current-digest")
    // Newly-created sessions are stored at revision 1; the final binding is
    // the expected revision used by the optimistic upsert predicate.
    expect(bind.mock.calls[0]?.[21]).toBe(1)
    expect(bind.mock.calls[0]?.[22]).toBe("user-1")
    expect(bind.mock.calls[0]?.[23]).toBe(session.id)
    expect(bind.mock.calls[0]?.[24]).toBe(0)
  })

  it("rejects stale session saves when the optimistic revision no longer matches", async () => {
    const bind = vi.fn(() => ({ run: vi.fn().mockResolvedValue({ meta: { changes: 0 } }) }))
    const db = { prepare: vi.fn(() => ({ bind })) } as unknown as D1Database
    const session = createSession({
      title: "Stale",
      content: [{ id: "node-1", type: "p", children: [{ text: "Hello" }] }],
    }, () => "Untitled")
    session.revision = 3
    expect(await saveSession(db, "user-1", session, { error: vi.fn() } as any)).toBe(false)
  })

  it("rejects a session reused with a different draft", async () => {
    const first = vi.fn().mockResolvedValue({ draft_id: "draft-1" })
    const db = { prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first })) })) } as unknown as D1Database
    await expect(validateSessionDraft(db, "user-1", "session-1", "draft-2")).resolves.toEqual({
      ok: false,
      code: "SESSION_DRAFT_MISMATCH",
    })
  })

  it("allows legacy sessions without a draft association", async () => {
    const first = vi.fn().mockResolvedValue({ draft_id: null })
    const db = { prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first })) })) } as unknown as D1Database
    await expect(validateSessionDraft(db, "user-1", "session-1", "draft-1")).resolves.toEqual({ ok: true })
  })
})
