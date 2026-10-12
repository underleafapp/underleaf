// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestPost } from "./cancel"

const authMocks = vi.hoisted(() => ({ getSessionUser: vi.fn() }))
vi.mock("../../../../utils/auth", () => ({
  getSessionUser: authMocks.getSessionUser,
  getContextSessionUser: authMocks.getSessionUser,
}))
vi.mock("../../../../utils/cors", () => ({ getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })) }))
vi.mock("../../../../utils/rate-limit", () => ({ isRateLimited: vi.fn() }))

import * as auth from "../../../../utils/auth"
import * as rateLimit from "../../../../utils/rate-limit"

const row = {
  user_id: "user-1", turn_id: "turn-1", session_id: "session-1", draft_id: "draft-1",
  status: "running", request_hash: "a".repeat(64), cancel_requested: 0,
  compile_attempts: 0, last_event_id: 0, created_at: 1, updated_at: 1,
}

function makeContext(firstValues: unknown[] = [row, row, { ...row, cancel_requested: 1 }]) {
  const first = vi.fn()
  for (const value of firstValues) first.mockResolvedValueOnce(value)
  const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const bind = vi.fn(() => ({ first, run }))
  const db = { prepare: vi.fn(() => ({ bind })) } as unknown as D1Database
  return {
    request: new Request("https://example.com/api/agent/session-1/turns/turn-1/cancel"),
    env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
    data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
    params: { sessionId: "session-1", turnId: "turn-1" },
  } as any
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "user-1" } } as any)
})

describe("agent turn cancellation endpoint", () => {
  it("requires authentication", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(401)
  })

  it("records cancellation and returns durable state", async () => {
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json() as { ok: boolean; code: string; turn: { cancelRequested: boolean } }
    expect(body.ok).toBe(true)
    expect(body.code).toBe("CANCEL_REQUESTED")
    expect(body.turn.cancelRequested).toBe(true)
  })

  it("returns not found without leaking another user's turn", async () => {
    const response = await onRequestPost(makeContext([null]))
    expect(response.status).toBe(404)
    expect((await response.json() as { code: string }).code).toBe("TURN_NOT_FOUND")
  })
})
