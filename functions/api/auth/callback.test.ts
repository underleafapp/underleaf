// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { onRequestGet } from "./callback"

vi.mock("../utils/auth", () => ({
  createSession: vi.fn(),
  parseCookies: (header: string | null) => Object.fromEntries((header ?? "").split(";").flatMap((part) => {
    const index = part.indexOf("=")
    return index < 0 ? [] : [[part.slice(0, index).trim(), part.slice(index + 1).trim()]]
  })),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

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
    request: new Request("https://example.com/api/auth/callback?code=abc123&state=xyz789", {
      headers: { Cookie: "__oauth_state=browser-binding" },
    }),
    env: {
      DB: { prepare: vi.fn() } as unknown as D1Database,
      AGENT_SESSIONS: kv,
      GOOGLE_CLIENT_ID: "google-client-id",
      GOOGLE_CLIENT_SECRET: "google-client-secret",
      GOOGLE_REDIRECT_URI: "https://example.com/api/auth/callback",
      FRONTEND_URL: "https://underleaf.xyz",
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
    vi.mocked(auth.createSession).mockResolvedValue({
      sessionId: "sess_123",
      cookie: "__session=sess_123; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000",
    })

    kv.get.mockResolvedValue(JSON.stringify({ browserBinding: "browser-binding" }))
    kv.delete.mockResolvedValue(undefined)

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

  it("redirects to frontend with auth_error when Google returns an error", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/callback?error=access_denied"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=access_denied")
    expect(location).not.toContain("session=")
  })

  it("redirects with auth_error when code is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/callback?state=xyz789"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=invalid_state")
    expect(response.headers.get("Set-Cookie")).toBeNull()
  })

  it("redirects with auth_error when state is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/callback?code=abc123"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=invalid_state")
  })

  it("redirects with auth_error when state is not in KV", async () => {
    kv.get.mockResolvedValue(null)
    const ctx = makeContext()
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=invalid_state")
    expect(response.headers.get("Set-Cookie")).toBeNull()
  })

  it("rejects a callback whose state was not initiated by this browser", async () => {
    kv.get.mockResolvedValue("different-browser")
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(302)
    expect(new URL(response.headers.get("Location") ?? "").searchParams.get("auth_error")).toBe("invalid_state")
    expect(auth.createSession).not.toHaveBeenCalled()
  })

  it("rejects a callback when the browser binding cookie is absent", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/callback?code=abc123&state=xyz789"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    expect(new URL(response.headers.get("Location") ?? "").searchParams.get("auth_error")).toBe("invalid_state")
    expect(kv.get).not.toHaveBeenCalled()
  })

  it("returns 500 when KV lookup fails", async () => {
    kv.get.mockRejectedValue(new Error("KV unavailable"))
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(500)
  })

  it("consumes the state exactly once on success", async () => {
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

    const mockDb = makeMockDb(null)
    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    expect(kv.delete).toHaveBeenCalledWith("auth_state:xyz789")
  })

  it("returns from Google sign-in to the preserved device approval URL", async () => {
    kv.get.mockResolvedValueOnce(JSON.stringify({ browserBinding: "browser-binding", returnTo: "/auth/device?code=ABCD-EFGH" }))
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: "google_device", email: "device@example.com", name: "Device", picture: "" }) } as any)
    const db = makeMockDb({ id: "device-user", deleted_at: null })
    const response = await onRequestGet(makeContext({ env: { ...makeContext().env, DB: db } }))
    expect(response.status).toBe(302)
    expect(response.headers.get("Location")).toBe("https://underleaf.xyz/auth/device?code=ABCD-EFGH")
  })

  it("hands desktop OAuth back as a one-time code and never creates a browser session", async () => {
    const challenge = "a".repeat(43)
    const desktopState = "b".repeat(43)
    kv.get.mockResolvedValueOnce(JSON.stringify({ browserBinding: "browser-binding", desktopChallenge: challenge, desktopState }))
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: "tok_123" }) } as any)
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: "google_desktop", email: "desktop@example.com", name: "Desktop", picture: "" }) } as any)
    const db = makeMockDb(null)

    const response = await onRequestGet(makeContext({ env: { ...makeContext().env, DB: db } }))

    expect(response.status).toBe(302)
    const handoff = new URL(response.headers.get("Location") ?? "")
    expect(handoff.protocol).toBe("underleaf:")
    expect(handoff.searchParams.get("state")).toBe(desktopState)
    expect(handoff.searchParams.get("code")).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(auth.createSession).not.toHaveBeenCalled()
    expect(findDbCall(db, "INSERT INTO desktop_auth_codes")).toBeDefined()
  })

  it("does not exchange an OAuth code when the single-use state cannot be consumed", async () => {
    kv.delete.mockRejectedValueOnce(new Error("KV unavailable"))

    const response = await onRequestGet(makeContext())

    expect(response.status).toBe(500)
    expect(fetch).not.toHaveBeenCalled()
    expect(auth.createSession).not.toHaveBeenCalled()
  })

  it("redirects with auth_error when token exchange fails", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: vi.fn().mockResolvedValue("Invalid grant"),
    } as any)
    const ctx = makeContext()
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=provider")
  })

  it("redirects with auth_error when user info fetch fails", async () => {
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
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).toContain("auth_error=provider")
  })

  it("sets the session cookie directly and omits the session from the URL on first login", async () => {
    const mockDb = makeMockDb(null)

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
    expect(location).toContain("is_new=true")
    expect(location).not.toContain("session=")

    const setCookie = response.headers.get("Set-Cookie")
    expect(setCookie).toContain("__session=sess_123")
    expect(setCookie).toContain("HttpOnly")
    expect(setCookie).toContain("Max-Age=")

    expect(findDbCall(mockDb, "INSERT INTO users")).toBeDefined()
    expect(findDbCall(mockDb, "UPDATE users SET whitelisted = 1")).toBeUndefined()
    expect(findDbCall(mockDb, "INSERT INTO waitlist")).toBeUndefined()
  })

  it("adds Secure attribute to the session cookie on https requests", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ access_token: "tok_123" }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({
          id: "google_secure",
          email: "secure@example.com",
          name: "Secure",
          picture: "",
        }),
      } as any)

    const mockDb = makeMockDb({ id: "u1", deleted_at: null })
    const ctx = makeContext({ env: { ...makeContext().env, DB: mockDb } })
    const response = await onRequestGet(ctx)
    const setCookie = response.headers.get("Set-Cookie")
    expect(setCookie).toContain("Secure")
  })

  it("omits is_new and Secure on http for returning users", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ access_token: "tok_123" }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({
          id: "google_existing",
          email: "existing@example.com",
          name: "Existing User",
          picture: "https://example.com/avatar.png",
        }),
      } as any)

    const mockDb = makeMockDb({ id: "existing_u1", deleted_at: null })
    const ctx = makeContext({
      env: { ...makeContext().env, DB: mockDb },
      request: new Request("http://localhost:8788/api/auth/callback?code=abc123&state=xyz789", {
        headers: { Cookie: "__oauth_state=browser-binding" },
      }),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(302)
    const location = response.headers.get("Location")
    expect(location).not.toContain("is_new=true")
    expect(location).not.toContain("session=")
    const setCookie = response.headers.get("Set-Cookie")
    expect(setCookie).not.toContain("Secure")
    expect(findDbCall(mockDb, "UPDATE users SET whitelisted = 1")).toBeUndefined()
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
    const updateCall = findDbCall(mockDb, "UPDATE users SET")
    expect(updateCall).toBeDefined()
    expect(updateCall).toContain("deleted_at = NULL")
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
