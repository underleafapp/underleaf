import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  parseCookies,
  getSessionUser,
  AuthService,
  AuthenticationRequiredError,
  createSession,
  deleteSession,
  cleanupExpiredSessions,
  expiredCookie,
  isAdminUser,
} from "./auth"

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

describe("parseCookies", () => {
  it("returns empty object for null header", () => {
    expect(parseCookies(null)).toEqual({})
  })

  it("returns empty object for empty string", () => {
    expect(parseCookies("")).toEqual({})
  })

  it("parses single cookie", () => {
    expect(parseCookies("token=abc123")).toEqual({ token: "abc123" })
  })

  it("parses multiple cookies", () => {
    const result = parseCookies("token=abc; theme=dark; lang=en")
    expect(result).toEqual({ token: "abc", theme: "dark", lang: "en" })
  })

  it("trims whitespace around cookie values", () => {
    expect(parseCookies("  token  =  abc  ")).toEqual({ token: "abc" })
  })

  it("skips malformed cookie parts without equals sign", () => {
    expect(parseCookies("token=abc; justtext")).toEqual({ token: "abc" })
  })
})

describe("isAdminUser", () => {
  it("uses explicit deployment configuration rather than the legacy waitlist flag", () => {
    const user = { id: "user-1", email: "Admin@Example.com" }
    expect(isAdminUser(user, { ADMIN_EMAILS: "admin@example.com" })).toBe(true)
    expect(isAdminUser(user, { ADMIN_USER_IDS: "user-1" })).toBe(true)
    expect(isAdminUser({ ...user, email: "other@example.com" }, { ADMIN_EMAILS: "admin@example.com" })).toBe(false)
    expect(isAdminUser(user, {})).toBe(false)
  })

  it("accepts comma or whitespace-separated configured identities", () => {
    expect(isAdminUser({ id: "user-2", email: "someone@example.com" }, {
      ADMIN_USER_IDS: "user-1, user-2",
    })).toBe(true)
    expect(isAdminUser({ id: "user-3", email: "ADMIN@example.com" }, {
      ADMIN_EMAILS: "other@example.com admin@example.com",
    })).toBe(true)
  })
})

describe("getSessionUser", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2024-01-15T12:00:00Z"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("returns null when no session cookie", async () => {
    const { db } = mockDb()
    const request = new Request("https://example.com")
    const result = await getSessionUser(request, { DB: db })
    expect(result).toBeNull()
  })

  it("returns null when session is expired or missing", async () => {
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue(null)
    const request = new Request("https://example.com", {
      headers: { Cookie: "__session=sess_123" },
    })
    const result = await getSessionUser(request, { DB: db })
    expect(result).toBeNull()
  })

  it("returns user for valid session", async () => {
    const { db, firstMock } = mockDb()
    const future = Date.now() + 30 * 24 * 60 * 60 * 1000
    firstMock
      .mockResolvedValueOnce({ id: "sess_123", user_id: "u1", created_at: Date.now(), expires_at: future })
      .mockResolvedValueOnce({ id: "u1", email: "test@example.com", name: "Test", avatar_url: null, plan: "premium", dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() })

    const request = new Request("https://example.com", {
      headers: { Cookie: "__session=sess_123" },
    })
    const result = await getSessionUser(request, { DB: db })
    expect(result).not.toBeNull()
    expect(result!.user.email).toBe("test@example.com")
    expect(result!.user.plan).toBe("premium")
  })

  it("refreshes session when near expiry", async () => {
    const { db, firstMock, runMock } = mockDb()
    const almostExpired = Date.now() + 60 * 60 * 1000
    firstMock
      .mockResolvedValueOnce({ id: "sess_123", user_id: "u1", created_at: Date.now(), expires_at: almostExpired })
      .mockResolvedValueOnce({ id: "u1", email: "a@b.com", name: "A", avatar_url: null, plan: "free", dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() })

    const request = new Request("https://example.com", {
      headers: { Cookie: "__session=sess_123" },
    })
    await getSessionUser(request, { DB: db })
    expect(runMock).toHaveBeenCalled()
  })
})

describe("AuthService", () => {
  it("memoizes one session lookup per request and database", async () => {
    const { db, firstMock } = mockDb()
    const future = Date.now() + 30 * 24 * 60 * 60 * 1000
    firstMock
      .mockResolvedValueOnce({ id: "sess_1", user_id: "u1", created_at: 1, expires_at: future })
      .mockResolvedValueOnce({ id: "u1", email: "u@example.com", name: null, avatar_url: null, plan: "free", dodo_customer_id: null, created_at: 1, updated_at: 1, whitelisted: 0, invited_by: null, onboarding_completed_at: null })
    const request = new Request("https://example.com", { headers: { Cookie: "__session=sess_1" } })
    const service = new AuthService()
    const first = service.optional(request, { DB: db })
    const second = service.optional(request, { DB: db })
    expect(second).toBe(first)
    await expect(second).resolves.toMatchObject({ user: { id: "u1" } })
    expect(firstMock).toHaveBeenCalledTimes(2)
  })

  it("provides an explicit required method without changing optional null semantics", async () => {
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue(null)
    const request = new Request("https://example.com", { headers: { Cookie: "__session=missing" } })
    const service = new AuthService()
    await expect(service.optional(request, { DB: db })).resolves.toBeNull()
    await expect(service.required(request, { DB: db })).rejects.toBeInstanceOf(AuthenticationRequiredError)
  })

  it("prefers the middleware session promise on context access", async () => {
    const service = new AuthService()
    const session = { user: { id: "u1" } } as any
    const cached = Promise.resolve(session)
    await expect(service.optionalContext({ request: new Request("https://example.com"), env: { DB: {} as D1Database }, data: { sessionUser: cached } })).resolves.toBe(session)
  })
})

describe("createSession", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2024-01-15T12:00:00Z"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("creates a session and returns cookie", async () => {
    const { db, firstMock, runMock } = mockDb()
    firstMock.mockResolvedValue({ count: 1 })

    const result = await createSession(db, "u1")
    expect(result.sessionId).toBeTruthy()
    expect(result.cookie).toContain("__session=")
    expect(result.cookie).toContain("HttpOnly")
    expect(runMock).toHaveBeenCalled()
  })

  it("cleans up excess sessions over limit", async () => {
    const { db, firstMock, runMock } = mockDb()
    firstMock.mockResolvedValue({ count: 25 })

    const result = await createSession(db, "u1")
    expect(result.sessionId).toBeTruthy()
    expect(runMock).toHaveBeenCalledTimes(3)
  })
})

describe("deleteSession", () => {
  it("marks session as deleted", async () => {
    const { db, runMock } = mockDb()

    await deleteSession(db, "sess_123")
    expect(runMock).toHaveBeenCalled()
  })
})

describe("cleanupExpiredSessions", () => {
  it("returns count of cleaned sessions", async () => {
    const { db, runMock } = mockDb()
    runMock.mockResolvedValue({ meta: { changes: 3 } })

    const count = await cleanupExpiredSessions(db)
    expect(count).toBe(3)
  })

  it("returns 0 when no sessions expired", async () => {
    const { db, runMock } = mockDb()
    runMock.mockResolvedValue({ meta: { changes: 0 } })

    const count = await cleanupExpiredSessions(db)
    expect(count).toBe(0)
  })
})

describe("expiredCookie", () => {
  it("is a cookie string with Max-Age=0", () => {
    expect(expiredCookie).toContain("__session=")
    expect(expiredCookie).toContain("Max-Age=0")
    expect(expiredCookie).toContain("HttpOnly")
  })
})

describe("deleteSession", () => {
  it("marks already deleted session as deleted again (idempotent)", async () => {
    const { db, runMock, prepareMock } = mockDb()
    await deleteSession(db, "sess_ghost")
    expect(prepareMock).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE sessions SET deleted_at")
    )
  })
})

describe("cleanupExpiredSessions", () => {
  it("handles D1 error gracefully", async () => {
    const { db, runMock } = mockDb()
    runMock.mockRejectedValue(new Error("D1 error"))
    await expect(cleanupExpiredSessions(db)).rejects.toThrow()
  })
})

describe("createSession edge cases", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2024-01-15T12:00:00Z"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("does not prune sessions when under limit", async () => {
    const { db, firstMock, runMock } = mockDb()
    firstMock.mockResolvedValue({ count: 5 })

    await createSession(db, "u1")
    expect(runMock).toHaveBeenCalledTimes(2)  // insert + cleanupExpired
  })

  it("prunes sessions when over limit", async () => {
    const { db, firstMock, runMock } = mockDb()
    firstMock.mockResolvedValue({ count: 25 })

    const result = await createSession(db, "u1")
    expect(result.sessionId).toBeTruthy()
    expect(runMock).toHaveBeenCalledTimes(3)
  })

  it("handles null activeCount gracefully", async () => {
    const { db, firstMock, runMock } = mockDb()
    firstMock.mockResolvedValue(null)

    await createSession(db, "u1")
    expect(runMock).toHaveBeenCalledTimes(2)
  })

  it("generates a valid session ID", async () => {
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue({ count: 1 })

    const result = await createSession(db, "u1")
    expect(result.sessionId).toBeTruthy()
    expect(typeof result.sessionId).toBe("string")
  })

  it("returns a cookie with SameSite=Lax", async () => {
    const { db, firstMock } = mockDb()
    firstMock.mockResolvedValue({ count: 1 })

    const result = await createSession(db, "u1")
    expect(result.cookie).toContain("SameSite=Lax")
    expect(result.cookie).toContain("Path=/")
  })
})

describe("getSessionUser edge cases", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2024-01-15T12:00:00Z"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("returns null when session query throws", async () => {
    const { db, firstMock } = mockDb()
    firstMock.mockRejectedValue(new Error("DB error"))
    const request = new Request("https://example.com", {
      headers: { Cookie: "__session=sess_err" },
    })
    const result = await getSessionUser(request, { DB: db })
    expect(result).toBeNull()
  })

  it("returns null when user query throws", async () => {
    const { db, firstMock } = mockDb()
    const future = Date.now() + 30 * 24 * 60 * 60 * 1000
    firstMock
      .mockResolvedValueOnce({ id: "sess_123", user_id: "u1", created_at: Date.now(), expires_at: future })
      .mockRejectedValueOnce(new Error("DB error"))
    const request = new Request("https://example.com", {
      headers: { Cookie: "__session=sess_123" },
    })
    const result = await getSessionUser(request, { DB: db })
    expect(result).toBeNull()
  })

  it("does not refresh session when far from expiry", async () => {
    const { db, firstMock, runMock } = mockDb()
    const farFuture = Date.now() + 25 * 24 * 60 * 60 * 1000
    firstMock
      .mockResolvedValueOnce({ id: "sess_123", user_id: "u1", created_at: Date.now(), expires_at: farFuture })
      .mockResolvedValueOnce({ id: "u1", email: "a@b.com", name: "A", avatar_url: null, plan: "free", dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() })
    const request = new Request("https://example.com", {
      headers: { Cookie: "__session=sess_123" },
    })
    await getSessionUser(request, { DB: db })
    expect(runMock).not.toHaveBeenCalled()
  })

  it("handles session refresh failure gracefully", async () => {
    const { db, firstMock, runMock } = mockDb()
    const almostExpired = Date.now() + 60 * 60 * 1000
    firstMock
      .mockResolvedValueOnce({ id: "sess_123", user_id: "u1", created_at: Date.now(), expires_at: almostExpired })
      .mockResolvedValueOnce({ id: "u1", email: "a@b.com", name: "A", avatar_url: null, plan: "free", dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() })
    runMock.mockRejectedValueOnce(new Error("Update failed"))
    const request = new Request("https://example.com", {
      headers: { Cookie: "__session=sess_123" },
    })
    const result = await getSessionUser(request, { DB: db })
    expect(result).not.toBeNull()
    expect(result!.user.email).toBe("a@b.com")
  })
})

describe("d1Query timeout", () => {
  it("rejects when D1 query times out", async () => {
    vi.useFakeTimers()
    const { d1Query } = await import("./auth")
    const slowPromise = new Promise<string>(() => {})
    const queryPromise = d1Query(slowPromise, 100)
    queryPromise.catch(() => {})
    await vi.advanceTimersByTimeAsync(100)
    await expect(queryPromise).rejects.toThrow("D1 query timed out")
    vi.useRealTimers()
  })

  it("resolves before timeout when query is fast", async () => {
    const { d1Query } = await import("./auth")
    const result = await d1Query(Promise.resolve("fast result"), 5000)
    expect(result).toBe("fast result")
  })

  it("clears timeout on resolution", async () => {
    vi.useFakeTimers()
    const clearSpy = vi.spyOn(globalThis, "clearTimeout")
    const { d1Query } = await import("./auth")
    await d1Query(Promise.resolve("ok"), 5000)
    expect(clearSpy).toHaveBeenCalled()
    vi.useRealTimers()
  })
})
