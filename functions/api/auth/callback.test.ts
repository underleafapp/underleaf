// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet } from "./callback"

vi.mock("../utils/auth", () => ({
  createSession: vi.fn(),
  parseCookies: vi.fn(),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

vi.mock("../utils/email", () => ({
  sendWelcomeEmail: vi.fn().mockResolvedValue(undefined),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"
import * as email from "../utils/email"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  return {
    request: new Request("https://example.com/api/auth/callback?code=abc123&state=xyz789"),
    env: {
      DB: { prepare: vi.fn() } as unknown as D1Database,
      AGENT_SESSIONS: {} as KVNamespace,
      GOOGLE_CLIENT_ID: "google-client-id",
      GOOGLE_CLIENT_SECRET: "google-client-secret",
      GOOGLE_REDIRECT_URI: "https://example.com/api/auth/callback",
    },
    data: { logger },
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("onRequestGet", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(auth.parseCookies).mockReturnValue({ auth_state: "xyz789" })
    vi.mocked(auth.createSession).mockResolvedValue({
      sessionId: "sess_123",
      cookie: "__session=sess_123; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000",
    })

    // Mock global fetch for token exchange and user info
    vi.stubGlobal("fetch", vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const ctx = makeContext()
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(429)
  })

  it("returns 400 when code is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/callback?state=xyz789"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 400 when state is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/callback?code=abc123"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 400 when state parameter doesn't match cookie", async () => {
    vi.mocked(auth.parseCookies).mockReturnValue({ auth_state: "different-state" })
    const ctx = makeContext()
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 401 when token exchange fails", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: vi.fn().mockResolvedValue("Invalid grant"),
    } as any)
    const ctx = makeContext()
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(401)
  })

  it("returns 401 when user info fetch fails", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ access_token: "tok_123" }),
      } as any)
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
      } as any)
    const ctx = makeContext()
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(401)
  })

  it("creates new user and grants access on first login", async () => {
    const existingUser = null
    const mockDb = makeMockDb(existingUser)
    
    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ access_token: "tok_123" }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({
          id: "google_456",
          email: "newuser@example.com",
          name: "New User",
          picture: "https://example.com/avatar.png",
        }),
      } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("session=sess_123")
    expect(location).toContain("is_new=true")

    expect(findDbCall(mockDb, "INSERT INTO users")).toBeDefined()
    expect(findDbCall(mockDb, "UPDATE users SET whitelisted = 1")).toBeDefined()
    expect(findDbCall(mockDb, "INSERT INTO waitlist")).toBeUndefined()
    const setCookie = response.headers.get("Set-Cookie")
    expect(setCookie).not.toContain("auth_ref")
  })

  it("updates existing user on subsequent login", async () => {
    const mockDb = makeMockDb(
      { id: "existing_u1", deleted_at: null },
    )

    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ access_token: "tok_123" }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({
          id: "google_456",
          email: "existing@example.com",
          name: "Existing User",
          picture: "https://example.com/avatar.png",
        }),
      } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).not.toContain("is_new=true")
    expect(findDbCall(mockDb, "UPDATE users SET whitelisted = 1")).toBeDefined()
  })

  it("restores soft-deleted user", async () => {
    const mockDb = makeMockDb(
      { id: "deleted_u1", deleted_at: 1000000 },
    )

    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ access_token: "tok_123" }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({
          id: "google_456",
          email: "deleted@example.com",
          name: "Restored User",
          picture: "https://example.com/avatar.png",
        }),
      } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    await onRequestGet(ctx)
    // Should update setting deleted_at to NULL
    const updateCall = findDbCall(mockDb, "UPDATE users SET")
    expect(updateCall).toBeDefined()
    expect(updateCall).toContain("deleted_at = NULL")
  })

  it("redirects with session cookie cleared", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ access_token: "tok_123" }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({
          id: "google_456", email: "a@b.com", name: "A", picture: "",
        }),
      } as any)

    const mockDb = makeMockDb(
      { id: "u1", deleted_at: null },
    )
    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    const setCookie = response.headers.get("Set-Cookie")
    expect(setCookie).toContain("auth_state=;")
    expect(setCookie).toContain("Max-Age=0")
    expect(setCookie).not.toContain("auth_ref")
  })

  it("grants access to all users on every sign-in", async () => {
    const mockDb = makeMockDb(
      { id: "u1", deleted_at: null },
    )

    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ access_token: "tok_123" }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({
          id: "google_999",
          email: "whitelisted@example.com",
          name: "Whitelisted",
          picture: "",
        }),
      } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)

    expect(findDbCall(mockDb, "UPDATE users SET whitelisted = 1")).toBeDefined()
    expect(findDbCall(mockDb, "INSERT INTO waitlist")).toBeUndefined()
  })

  it("sends welcome email for new users when RESEND_API_KEY configured", async () => {
    vi.mocked(email.sendWelcomeEmail).mockClear()
    const mockDb = makeMockDb(null)

    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ access_token: "tok_123" }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({
          id: "google_emailtest",
          email: "emailtest@example.com",
          name: "Email Test",
          picture: "",
        }),
      } as any)

    const ctx = makeContext({
      env: {
        ...makeContext().env,
        DB: mockDb,
        RESEND_API_KEY: "re_test_key",
      },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)

    expect(vi.mocked(email.sendWelcomeEmail)).toHaveBeenCalledWith(
      "re_test_key",
      "emailtest@example.com",
      "Email Test",
      expect.stringContaining("example.com"),
    )
  })

  it("does not send welcome email for returning users", async () => {
    vi.mocked(email.sendWelcomeEmail).mockClear()
    const mockDb = makeMockDb(
      { id: "u1", deleted_at: null },
    )

    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ access_token: "tok_123" }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({
          id: "google_returning",
          email: "returning@example.com",
          name: "Returning",
          picture: "",
        }),
      } as any)

    const ctx = makeContext({
      env: {
        ...makeContext().env,
        DB: mockDb,
        RESEND_API_KEY: "re_test_key",
      },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)

    expect(vi.mocked(email.sendWelcomeEmail)).not.toHaveBeenCalled()
  })
})

function makeMockDb(
  existingUser: { id: string; deleted_at: number | null } | null,
) {
  const calls: string[] = []
  const runStub = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const prepareMock = vi.fn((sql: string) => {
    calls.push(sql)
    return {
      bind: vi.fn(() => {
        if (sql.includes("FROM users WHERE google_sub")) {
          return { first: vi.fn().mockResolvedValue(existingUser), run: runStub }
        }
        return { run: runStub }
      }),
      first: vi.fn().mockResolvedValue(null),
      run: runStub,
    }
  })
  prepareMock._calls = calls
  return { prepare: prepareMock } as unknown as D1Database
}

function findDbCall(db: D1Database, fragment: string): string | undefined {
  const prepare = db.prepare as any
  return prepare._calls?.find((c: string) => c.includes(fragment))
}
