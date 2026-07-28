// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { onRequestPost } from "./redeem"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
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
import { sendWelcomeEmail } from "../utils/email"

const DEFAULT_INVITE = { id: "inv_1", owner_user_id: "owner_1", used_by_user_id: null }
const INVITE_NULL = Symbol("invite-null")

function makeMockDb(inviteResult?: typeof DEFAULT_INVITE | typeof INVITE_NULL | null) {
  const calls: string[] = []
  const prepareMock = vi.fn((sql: string) => {
    calls.push(sql)
    const bind = vi.fn(() => {
      if (sql.includes("FROM invite_codes WHERE code")) {
        const result = inviteResult === INVITE_NULL
          ? null
          : inviteResult ?? DEFAULT_INVITE
        return { first: vi.fn().mockResolvedValue(result) }
      }
      return { first: vi.fn().mockResolvedValue(null), run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }) }
    })
    return { bind, first: vi.fn().mockResolvedValue(null), run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }) }
  })
  prepareMock._calls = calls
  return { prepare: prepareMock } as unknown as D1Database
}

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    request: new Request("https://example.com/api/waitlist/redeem", {
      method: "POST",
      body: JSON.stringify({ code: "UNDER-ABC123" }),
    }),
    env: {
      DB: makeMockDb(),
      RESEND_API_KEY: "re_abc123",
      FRONTEND_URL: "https://underleaf.xyz",
    },
    data: {},
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("onRequestPost (redeem)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "user_1", email: "user@example.com", name: "Test User", whitelisted: 0 } as any,
    })
    vi.mocked(sendWelcomeEmail).mockResolvedValue(undefined)
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns 400 when code is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/waitlist/redeem", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 404 when code is invalid", async () => {
    const db = makeMockDb(INVITE_NULL)
    const ctx = makeContext({ env: { ...makeContext().env, DB: db } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(404)
  })

  it("returns 409 when code already used", async () => {
    const db = makeMockDb({ id: "inv_1", owner_user_id: "owner_1", used_by_user_id: "someone_else" })
    const ctx = makeContext({ env: { ...makeContext().env, DB: db } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(409)
  })

  it("whitelists user and sends welcome email on success", async () => {
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toEqual({ ok: true })

    expect(sendWelcomeEmail).toHaveBeenCalledWith(
      "re_abc123",
      "user@example.com",
      "Test User",
      "https://underleaf.xyz",
    )
  })

  it("returns ok even when email fails (fire-and-forget)", async () => {
    vi.mocked(sendWelcomeEmail).mockRejectedValue(new Error("Resend down"))
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toEqual({ ok: true })
  })

  it("normalizes code to uppercase", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/waitlist/redeem", {
        method: "POST",
        body: JSON.stringify({ code: "under-abc123" }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
  })

  it("trims whitespace from code", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/waitlist/redeem", {
        method: "POST",
        body: JSON.stringify({ code: "  UNDER-ABC123  " }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
  })
})
