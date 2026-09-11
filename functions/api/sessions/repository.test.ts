import { describe, expect, it, vi } from "vitest"
import { listSessions, parseSessionListRow } from "./repository"

describe("session repository", () => {
  it("parses only rows that satisfy the session list contract", () => {
    expect(parseSessionListRow({ id: "s1", title: "  Session 1 ", updated_at: 12, draft_id: "d1" })).toEqual({
      id: "s1", title: "  Session 1 ", updated_at: 12, draft_id: "d1",
    })
    expect(parseSessionListRow({ id: "s2", title: null, updated_at: 0, draft_id: null })).toBeTruthy()
    expect(parseSessionListRow({ id: "bad", updated_at: "12" })).toBeNull()
  })

  it("uses the named draft-filter query and maps rows to the API contract", async () => {
    const all = vi.fn().mockResolvedValue({ results: [
      { id: "s1", title: "  Session 1 ", updated_at: 12, draft_id: "d1" },
      { id: "s2", title: "", updated_at: 13, draft_id: null },
      { id: "invalid", title: "ignored", updated_at: "13", draft_id: null },
    ] })
    const bind = vi.fn().mockReturnValue({ all })
    const prepare = vi.fn().mockReturnValue({ bind })
    const result = await listSessions({ prepare } as unknown as D1Database, { userId: "u1", draftId: "d1", limit: 20, offset: 0 })

    expect(prepare).toHaveBeenCalledWith(expect.stringContaining("WHERE user_id = ? AND draft_id = ?"))
    expect(bind).toHaveBeenCalledWith("u1", "d1", 20, 0)
    expect(result).toEqual([
      { id: "s1", title: "Session 1", updatedAt: 12_000, draftId: "d1" },
      { id: "s2", title: "Untitled Session", updatedAt: 13_000 },
    ])
  })
})
