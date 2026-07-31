// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet } from "./me"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

import * as auth from "../utils/auth"

function makeMockDb(waitlistEntry: { position: number; status: string } | null) {
  const prepareMock = vi.fn((sql: string) => ({
    bind: vi.fn(() => ({
      first: vi.fn().mockResolvedValue(waitlistEntry),
    })),
  }))
  return { prepare: prepareMock } as unknown as D1Database
}

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    request: new Request("https://example.com/api/auth/me"),
    env: { DB: makeMockDb(null) },
    data: {},
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("onRequestGet (me)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns null user when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.user).toBeNull()
  })

  it("returns user with waitlist info when not whitelisted", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "test@example.com", name: "Test", avatar_url: null, plan: "free", whitelisted: 0 },
    })
    const db = makeMockDb({ position: 4, status: "waiting" })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    const body = await response.json()
    expect(body.waitlist.access_granted).toBe(false)
    expect(body.waitlist.position).toBe(4)
    expect(body.waitlist.status).toBe("waiting")
    expect(body.waitlist.referral_code).toBeUndefined()
  })

  it("grants access when whitelisted", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u2", email: "pro@example.com", name: "Pro", avatar_url: null, plan: "pro", whitelisted: 1 },
    })
    const response = await onRequestGet(makeContext())
    const body = await response.json()
    expect(body.waitlist.access_granted).toBe(true)
    expect(body.waitlist.position).toBeNull()
  })

  it("includes the onboarding completion timestamp in the user payload", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u3", email: "done@example.com", name: "Done", avatar_url: null, plan: "free", whitelisted: 1, onboarding_completed_at: 1234567890 },
    })
    const response = await onRequestGet(makeContext())
    const body = await response.json()
    expect(body.user.onboarding_completed_at).toBe(1234567890)
  })
})
