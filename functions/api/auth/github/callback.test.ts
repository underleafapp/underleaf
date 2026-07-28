// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet } from "./callback"

vi.mock("../../utils/auth", () => ({
  createSession: vi.fn(),
  parseCookies: vi.fn(),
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

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  return {
    request: new Request("https://example.com/api/auth/github/callback?code=abc123&state=xyz789"),
    env: {
      DB: { prepare: vi.fn() } as unknown as D1Database,
      AGENT_SESSIONS: {} as KVNamespace,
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
  userLookupResult: { id: string; deleted_at: number | null; whitelisted: number } | null,
  waitlistEntry: { id: string; pre_approved?: number } | null = null,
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
        if (sql.includes("FROM waitlist WHERE email")) {
          return { first: vi.fn().mockResolvedValue(waitlistEntry), run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }) }
        }
        if (sql.includes("COALESCE(MAX(position)")) {
          return { first: vi.fn().mockResolvedValue({ max_pos: 5 }), run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }) }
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
    vi.mocked(auth.parseCookies).mockReturnValue({ auth_state: "xyz789" })
    vi.mocked(auth.createSession).mockResolvedValue({
      sessionId: "sess_123",
      cookie: "__session=sess_123; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000",
    })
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

  it("returns 401 when OAuth error present", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/github/callback?error=access_denied"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(401)
  })

  it("returns 400 when code is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/github/callback?state=xyz789"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 400 when state is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/github/callback?code=abc123"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 400 when state parameter doesn't match cookie", async () => {
    vi.mocked(auth.parseCookies).mockReturnValue({ auth_state: "different-state" })
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(400)
  })

  it("returns 401 when token exchange fails", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false, status: 400,
      text: vi.fn().mockResolvedValue("Invalid grant"),
    } as any)
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns 401 when user fetch fails", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: false, status: 401 } as any)
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(401)
  })

  it("creates new user on first login", async () => {
    const mockDb = makeMockDb(null)
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 12345, login: "newuser", name: "New User", email: "new@example.com", avatar_url: "https://avatars.com/1" }) } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("session=sess_123")
    expect(location).toContain("is_new=true")

    const insertSql = findDbCall(mockDb, "INSERT INTO waitlist")
    expect(insertSql).toBeDefined()
    expect(insertSql).not.toContain("referral_code")
    const setCookie = response.headers.get("Set-Cookie")
    expect(setCookie).not.toContain("auth_ref")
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

  it("returns 400 when no verified email found", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 12345, login: "user", name: "User", email: null, avatar_url: "" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue([{ email: "unverified@example.com", primary: false, verified: false }]) } as any)

    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(400)
  })

  it("updates existing user on subsequent login", async () => {
    const mockDb = makeMockDb({ id: "existing_u1", deleted_at: null, whitelisted: 1 })
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 12345, login: "existing", name: "Existing User", email: "existing@example.com", avatar_url: "" }) } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).not.toContain("is_new=true")
  })

  it("restores soft-deleted user", async () => {
    const mockDb = makeMockDb({ id: "deleted_u1", deleted_at: 1000000, whitelisted: 1 })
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

  it("redirects with auth_state cookie cleared", async () => {
    const mockDb = makeMockDb({ id: "u1", deleted_at: null, whitelisted: 1 })
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 12345, login: "user", name: "User", email: "user@example.com", avatar_url: "" }) } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    const setCookie = response.headers.get("Set-Cookie")
    expect(setCookie).toContain("auth_state=;")
    expect(setCookie).toContain("Max-Age=0")
    expect(setCookie).not.toContain("auth_ref")
  })

  it("adds non-whitelisted user to waitlist without referral_code", async () => {
    const mockDb = makeMockDb(null)

    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 67890, login: "newguy", name: "New Guy", email: "newguy@example.com", avatar_url: "" }) } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)

    const insertSql = findDbCall(mockDb, "INSERT INTO waitlist")
    expect(insertSql).toBeDefined()
    expect(insertSql).not.toContain("referral_code")
    expect(insertSql).not.toContain("referred_by")
  })

  it("does not add whitelisted user to waitlist", async () => {
    const mockDb = makeMockDb({ id: "whitelisted_u1", deleted_at: null, whitelisted: 1 })

    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 11111, login: "alreadyin", name: "Already In", email: "already@example.com", avatar_url: "" }) } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)

    expect(findDbCall(mockDb, "INSERT INTO waitlist")).toBeUndefined()
  })

  it("pre-approves user when waitlist entry has pre_approved=1", async () => {
    const mockDb = makeMockDb(
      null,
      { id: "wl_id", pre_approved: 1 }
    )

    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 22222, login: "approved", name: "Approved User", email: "approved@example.com", avatar_url: "" }) } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)

    const whitelistUpdate = findDbCall(mockDb, "UPDATE users SET whitelisted = 1")
    expect(whitelistUpdate).toBeDefined()

    const deleteCall = findDbCall(mockDb, "DELETE FROM waitlist")
    expect(deleteCall).toBeDefined()

    expect(findDbCall(mockDb, "INSERT INTO waitlist")).toBeUndefined()
  })

  it("does not pre-approve when waitlist entry has pre_approved=0", async () => {
    const mockDb = makeMockDb(
      null,
      { id: "wl_id", pre_approved: 0 }
    )

    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 33333, login: "notapproved", name: "Not Approved", email: "notapproved@example.com", avatar_url: "" }) } as any)

    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)

    expect(findDbCall(mockDb, "UPDATE users SET whitelisted = 1")).toBeUndefined()
    expect(findDbCall(mockDb, "DELETE FROM waitlist")).toBeUndefined()
    expect(findDbCall(mockDb, "INSERT INTO waitlist")).toBeUndefined()
  })

  it("sends welcome email when pre-approving with RESEND_API_KEY configured", async () => {
    vi.mocked(email.sendWelcomeEmail).mockClear()
    const mockDb = makeMockDb(
      null,
      { id: "wl_id", pre_approved: 1 }
    )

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
})

function findDbCall(db: D1Database, fragment: string): string | undefined {
  const prepare = db.prepare as any
  return prepare._calls?.find((c: string) => c.includes(fragment))
}
