// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost } from "./recheck"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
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

function makeMockDb(waitlistEntry: { id: string; pre_approved?: number } | null) {
  const calls: string[] = []
  const runStub = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const prepareMock = vi.fn((sql: string) => {
    calls.push(sql)
    return {
      bind: vi.fn(() => {
        if (sql.includes("FROM waitlist WHERE email")) {
          return { first: vi.fn().mockResolvedValue(waitlistEntry), run: runStub }
        }
        return { run: runStub }
      }),
      run: runStub,
    }
  })
  prepareMock._calls = calls
  return { prepare: prepareMock } as unknown as D1Database
}

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    request: new Request("https://example.com/api/auth/recheck", { method: "POST" }),
    env: { DB: makeMockDb(null) },
    data: {},
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("onRequestPost (recheck)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(401)
    const body = await response.json()
    expect(body.error).toBe("Authentication required")
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(429)
  })

  it("returns access_granted=true when already whitelisted", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "whitelisted@example.com", name: "Already In", avatar_url: null, plan: "free", whitelisted: 1 },
    })
    const response = await onRequestPost(makeContext())
    const body = await response.json()
    expect(body.updated).toBe(false)
    expect(body.access_granted).toBe(true)
  })

  it("returns updated=false when no waitlist entry exists", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u2", email: "nowaitlist@example.com", name: "No Entry", avatar_url: null, plan: "free", whitelisted: 0 },
    })
    const db = makeMockDb(null)
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    const body = await response.json()
    expect(body.updated).toBe(false)
    expect(body.access_granted).toBe(false)
  })

  it("returns updated=false when waitlist entry has pre_approved=0", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u3", email: "pending@example.com", name: "Pending", avatar_url: null, plan: "free", whitelisted: 0 },
    })
    const db = makeMockDb({ id: "wl_id", pre_approved: 0 })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    const body = await response.json()
    expect(body.updated).toBe(false)
    expect(body.access_granted).toBe(false)
  })

  it("whitelists user and returns updated=true when pre_approved=1", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u4", email: "approved@example.com", name: "Approved", avatar_url: null, plan: "free", whitelisted: 0 },
    })
    const db = makeMockDb({ id: "wl_id", pre_approved: 1 })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    const body = await response.json()
    expect(body.updated).toBe(true)
    expect(body.access_granted).toBe(true)

    const whitelistUpdate = findDbCall(db, "UPDATE users SET whitelisted = 1, updated_at = ?")
    expect(whitelistUpdate).toBeDefined()

    const deleteCall = findDbCall(db, "DELETE FROM waitlist")
    expect(deleteCall).toBeDefined()
  })

  it("sends welcome email when pre-approving with RESEND_API_KEY configured", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u5", email: "emailtest@example.com", name: "Email Test", avatar_url: null, plan: "free", whitelisted: 0 },
    })
    const db = makeMockDb({ id: "wl_id", pre_approved: 1 })

    const request = new Request("https://underleaf.xyz/api/auth/recheck", { method: "POST" })
    const ctx = makeContext({
      request,
      env: { DB: db, RESEND_API_KEY: "re_test_key", FRONTEND_URL: "https://underleaf.xyz" },
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)

    expect(vi.mocked(email.sendWelcomeEmail)).toHaveBeenCalledWith(
      "re_test_key",
      "emailtest@example.com",
      "Email Test",
      "https://underleaf.xyz",
    )
  })

  it("returns updated=false when user has no email", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u6", email: null, name: "No Email", avatar_url: null, plan: "free", whitelisted: 0 } as any,
    })
    const response = await onRequestPost(makeContext())
    const body = await response.json()
    expect(body.updated).toBe(false)
    expect(body.access_granted).toBe(false)
  })
})

function findDbCall(db: D1Database, fragment: string): string | undefined {
  const prepare = db.prepare as any
  return prepare._calls?.find((c: string) => c.includes(fragment))
}
