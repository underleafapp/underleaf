// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet } from "./me"
import { createTestUser } from "../testing"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

import * as auth from "../utils/auth"

function makeMockDb() {
  const prepareMock = vi.fn((sql: string) => ({
    bind: vi.fn(() => ({
      first: vi.fn().mockResolvedValue(null),
    })),
  }))
  return { prepare: prepareMock } as unknown as D1Database
}

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    request: new Request("https://example.com/api/auth/me"),
    env: { DB: makeMockDb() },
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

  it("permits Electron's opaque origin to read a cookie-authenticated response", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestGet(makeContext({
      request: new Request("https://example.com/api/auth/me", { headers: { Origin: "null" } }),
    }))
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("null")
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true")
    expect(response.headers.get("Cache-Control")).toContain("no-store")
  })

  it("returns the signed-in user payload", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: createTestUser({ id: "u1", email: "test@example.com", name: "Test", whitelisted: 1 }),
    })
    const response = await onRequestGet(makeContext())
    const body = await response.json()
    expect(body.user).toMatchObject({
      id: "u1",
      email: "test@example.com",
      plan: "free",
      whitelisted: 1,
    })
    expect(body.waitlist).toBeUndefined()
  })

  it("includes the onboarding completion timestamp in the user payload", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: createTestUser({ id: "u3", email: "done@example.com", name: "Done", whitelisted: 1, onboarding_completed_at: 1234567890 }),
    })
    const response = await onRequestGet(makeContext())
    const body = await response.json()
    expect(body.user.onboarding_completed_at).toBe(1234567890)
  })

  it("returns 500 when session lookup fails", async () => {
    vi.mocked(auth.getSessionUser).mockRejectedValue(new Error("DB down"))
    const logger = { error: vi.fn(), info: vi.fn(), warn: vi.fn() }
    const ctx = makeContext({ data: { logger } })

    const response = await onRequestGet(ctx)

    expect(response.status).toBe(500)
    expect(logger.error).toHaveBeenCalled()
  })
})
