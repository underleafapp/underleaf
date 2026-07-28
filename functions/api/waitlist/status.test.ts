// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet } from "./status"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function makeMockDb(waitlistEntry: { position: number; status: string } | null) {
  const calls: string[] = []
  const prepareMock = vi.fn((sql: string) => {
    calls.push(sql)
    return {
      bind: vi.fn(() => ({
        first: vi.fn().mockResolvedValue(waitlistEntry),
      })),
      first: vi.fn().mockResolvedValue(null),
    }
  })
  prepareMock._calls = calls
  return { prepare: prepareMock } as unknown as D1Database
}

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    request: new Request("https://example.com/api/waitlist/status?email=test@example.com"),
    env: { DB: makeMockDb(null) },
    data: {},
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("onRequestGet (status)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns on_waitlist false when email parameter missing and no session", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/waitlist/status"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toBe("Email or authentication required")
  })

  it("returns waitlist entry for given email", async () => {
    const db = makeMockDb({ position: 3, status: "waiting" })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.on_waitlist).toBe(true)
    expect(body.position).toBe(3)
    expect(body.status).toBe("waiting")
  })

  it("returns on_waitlist false when email not on waitlist", async () => {
    const ctx = makeContext()
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.on_waitlist).toBe(false)
  })

  it("does not return referral_code or referred_by", async () => {
    const db = makeMockDb({ position: 5, status: "waiting" })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    const body = await response.json()
    expect(body.referral_code).toBeUndefined()
    expect(body.referred_by).toBeUndefined()
  })
})
