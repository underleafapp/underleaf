import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  parseCookies,
  getSessionUser,
  createSession,
  deleteSession,
  cleanupExpiredSessions,
  expiredCookie,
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
    expect(runMock).toHaveBeenCalledTimes(4)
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
