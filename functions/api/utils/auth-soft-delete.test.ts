import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { getSessionUser } from "./auth"

function mockDb() {
  const firstMock = vi.fn()
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: runMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    db: { prepare: prepareMock } as unknown as D1Database,
    firstMock,
    runMock,
    bindMock,
    prepareMock,
  }
}

describe("getSessionUser with soft-deleted users", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2024-01-15T12:00:00Z"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("returns null for valid session but soft-deleted user", async () => {
    const { db, firstMock } = mockDb()
    const future = Date.now() + 30 * 24 * 60 * 60 * 1000

    firstMock
      .mockResolvedValueOnce({ id: "sess_123", user_id: "u1", created_at: Date.now(), expires_at: future })
      .mockResolvedValueOnce(null)

    const request = new Request("https://example.com", {
      headers: { Cookie: "__session=sess_123" },
    })
    const result = await getSessionUser(request, { DB: db })
    expect(result).toBeNull()
    expect(firstMock).toHaveBeenCalledTimes(2)
  })

  it("queries user with deleted_at IS NULL clause", async () => {
    const { db, firstMock, prepareMock } = mockDb()
    const future = Date.now() + 30 * 24 * 60 * 60 * 1000

    firstMock
      .mockResolvedValueOnce({ id: "sess_123", user_id: "u1", created_at: Date.now(), expires_at: future })
      .mockResolvedValueOnce({ id: "u1", email: "a@b.com", name: "A", avatar_url: null, plan: "free", dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() })

    const request = new Request("https://example.com", {
      headers: { Cookie: "__session=sess_123" },
    })
    await getSessionUser(request, { DB: db })

    const calls = prepareMock.mock.calls
    const userQueryIdx = calls.length === 2 ? 1 : calls.findIndex(
      (call: string[]) => call[0].includes("users")
    )
    const userQuery = calls[userQueryIdx][0] as string
    expect(userQuery).toContain("deleted_at IS NULL")
  })
})
