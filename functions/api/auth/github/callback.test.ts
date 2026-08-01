// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { onRequestGet } from "./callback"

vi.mock("../../utils/auth", () => ({
  createSession: vi.fn(),
}))

vi.mock("../../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

vi.mock("../../utils/email", () => ({
  sendWelcomeEmail: vi.fn().mockResolvedValue(undefined),
}))

import * as auth from "../../utils/auth"
import * as rateLimit from "../../utils/rate-limit"
import * as email from "../../utils/email"

function mockKv() {
  return { get: vi.fn(), delete: vi.fn() } as unknown as KVNamespace
}

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

const kv = mockKv()

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  return {
    request: new Request("https://example.com/api/auth/github/callback?code=abc123&state=xyz789"),
    env: {
      DB: { prepare: vi.fn() } as unknown as D1Database,
      AGENT_SESSIONS: kv,
      GITHUB_CLIENT_ID: "github-client-id",
      GITHUB_CLIENT_SECRET: "github-client-secret",
      GITHUB_REDIRECT_URI: "https://example.com/api/auth/github/callback",
      FRONTEND_URL: "https://underleaf.xyz",
    },
    data: { logger },
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

function makeMockDb(
  userLookupResult: { id: string; deleted_at: number | null } | null,
) {
  const calls: string[] = []
  const prepareMock = vi.fn((sql: string) => {
    calls.push(sql)
    return {
      bind: vi.fn(() => {
        if (sql.includes("FROM users WHERE github_sub")) {
          return { first: vi.fn().mockResolvedValue(userLookupResult), run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }) }
        }
        if (sql.includes("FROM users WHERE email")) {
          return { first: vi.fn().mockResolvedValue(userLookupResult), run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }) }
        }
        return {
          first: vi.fn().mockResolvedValue(null),
          run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
        }
      }),
      first: vi.fn().mockResolvedValue(null),
      run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
    }
  })
  prepareMock._calls = calls
  return { prepare: prepareMock } as unknown as D1Database
}

describe("GitHub OAuth Callback", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(auth.createSession).mockResolvedValue({
      sessionId: "sess_123",
      cookie: "__session=sess_123; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000",
    })

    kv.get.mockResolvedValue("github")
    kv.delete.mockResolvedValue(undefined)

    vi.stubGlobal("fetch", vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(429)
  })

  it("redirects with auth_error when GitHub returns an OAuth error", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/github/callback?error=access_denied"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=access_denied")
    expect(location).not.toContain("session=")
  })

  it("redirects with auth_error when code is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/github/callback?state=xyz789"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=invalid_state")
  })

  it("redirects with auth_error when state is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/github/callback?code=abc123"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=invalid_state")
  })

  it("redirects with auth_error when state is not in KV", async () => {
    kv.get.mockResolvedValue(null)
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=invalid_state")
    expect(response.headers.get("Set-Cookie")).toBeNull()
  })

  it("returns 500 when KV lookup fails", async () => {
    kv.get.mockRejectedValue(new Error("KV unavailable"))
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(500)
  })

  it("consumes the state exactly once on success", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 12345, login: "user", name: "User", email: "new@example.com", avatar_url: "" }) } as any)

    const mockDb = makeMockDb(null)
    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    expect(kv.delete).toHaveBeenCalledWith("auth_state:xyz789")
  })

  it("redirects with auth_error when token exchange fails", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false, status: 400,
      text: vi.fn().mockResolvedValue("Invalid grant"),
    } as any)
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=provider")
  })

  it("redirects with auth_error when user fetch fails", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: false, status: 401 } as any)
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=provider")
  })

  it("sets the session cookie directly and omits the session from the URL on first login", async () => {
    const mockDb = makeMockDb(null)
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 12345, login: "newuser", name: "New User", email: "new@example.com", avatar_url: "https://avatars.com/1" }) } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("is_new=true")
    expect(location).not.toContain("session=")

    const setCookie = response.headers.get("Set-Cookie")
    expect(setCookie).toContain("__session=sess_123")
    expect(setCookie).toContain("HttpOnly")
    expect(setCookie).toContain("Max-Age=")

    expect(findDbCall(mockDb, "INSERT INTO users")).toBeDefined()
    expect(findDbCall(mockDb, "UPDATE users SET whitelisted = 1")).toBeDefined()
    expect(findDbCall(mockDb, "INSERT INTO waitlist")).toBeUndefined()
  })

  it("fetches email from GitHub emails endpoint when not in profile", async () => {
    const mockDb = makeMockDb(null)
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 12345, login: "user", name: "User", email: null, avatar_url: "" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue([{ email: "primary@example.com", primary: true, verified: true }]) } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
  })

  it("redirects with auth_error when no verified email found", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 12345, login: "user", name: "User", email: null, avatar_url: "" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue([{ email: "unverified@example.com", primary: false, verified: false }]) } as any)

    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=provider")
  })

  it("omits is_new for returning users and sets the cookie", async () => {
    const mockDb = makeMockDb({ id: "existing_u1", deleted_at: null })
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 12345, login: "existing", name: "Existing User", email: "existing@example.com", avatar_url: "" }) } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).not.toContain("is_new=true")
    expect(location).not.toContain("session=")
    const setCookie = response.headers.get("Set-Cookie")
    expect(setCookie).toContain("__session=sess_123")
    expect(findDbCall(mockDb, "UPDATE users SET whitelisted = 1")).toBeDefined()
  })

  it("restores soft-deleted user", async () => {
    const mockDb = makeMockDb({ id: "deleted_u1", deleted_at: 1000000 })
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 12345, login: "restored", name: "Restored", email: "restored@example.com", avatar_url: "" }) } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const prepare = mockDb.prepare as any
    const updateSql = prepare._calls.find((c: string) => c.includes("UPDATE users SET") && c.includes("deleted_at = NULL"))
    expect(updateSql).toBeDefined()
  })

  it("sends welcome email for new users when RESEND_API_KEY configured", async () => {
    vi.mocked(email.sendWelcomeEmail).mockClear()
    const mockDb = makeMockDb(null)

    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 44444, login: "emailtest", name: "Email Test", email: "emailtest@example.com", avatar_url: "" }) } as any)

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
      expect.stringContaining("underleaf.xyz"),
    )
  })

  it("does not send welcome email for returning users", async () => {
    vi.mocked(email.sendWelcomeEmail).mockClear()
    const mockDb = makeMockDb({ id: "u1", deleted_at: null })

    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 44444, login: "returning", name: "Returning", email: "returning@example.com", avatar_url: "" }) } as any)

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

function findDbCall(db: D1Database, fragment: string): string | undefined {
  const prepare = db.prepare as any
  return prepare._calls?.find((c: string) => c.includes(fragment))
}
