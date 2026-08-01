// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost } from "./migrate"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

import { getSessionUser } from "../utils/auth"

function makeContext(overrides: Record<string, unknown> = {}) {
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 5 } })
  const bindMock = vi.fn().mockReturnValue({ run: runMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  const db = { prepare: prepareMock } as unknown as D1Database

  return {
    request: new Request("https://example.com/api/sessions/migrate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ anonymousId: "anon-123" }),
    }),
    env: { DB: db },
    data: {},
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("sessions/migrate onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "auth-user-1", email: "a@b.com", name: "Auth User" },
    } as any)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null)
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns 400 when anonymousId is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/sessions/migrate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 0 when anonymousId matches authenticated user", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "same-user", email: "a@b.com", name: "Same" },
    } as any)
    const ctx = makeContext({
      request: new Request("https://example.com/api/sessions/migrate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ anonymousId: "same-user" }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.migrated).toBe(0)
  })

  it("migrates sessions and uploads from anonymous to authenticated user", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 3 } })
    const bindMock = vi.fn().mockReturnValue({ run: runMock })
    const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
    const db = { prepare: prepareMock } as unknown as D1Database

    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.migrated).toBe(6)

    const sqls = prepareMock.mock.calls.map(c => String(c[0]))
    expect(sqls.filter(s => s.includes("UPDATE chat_sessions"))).toHaveLength(1)
    expect(sqls.filter(s => s.includes("UPDATE uploads"))).toHaveLength(1)
  })

  it("still migrates chat sessions when the uploads table is missing", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const runMock = vi.fn()
        .mockResolvedValueOnce({ meta: { changes: 3 } })
        .mockRejectedValueOnce(new Error("no such table: uploads"))
      const bindMock = vi.fn().mockReturnValue({ run: runMock })
      const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
      const db = { prepare: prepareMock } as unknown as D1Database

      const ctx = makeContext({ env: { DB: db } })
      const response = await onRequestPost(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.migrated).toBe(3)
      expect(runMock).toHaveBeenCalledTimes(2)
    } finally {
      consoleSpy.mockRestore()
    }
  })

  it("returns 0 migrated when no sessions match", async () => {
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 0 } })
    const bindMock = vi.fn().mockReturnValue({ run: runMock })
    const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
    const db = { prepare: prepareMock } as unknown as D1Database

    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    const body = await response.json()
    expect(body.migrated).toBe(0)
  })
})
