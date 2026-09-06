// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestGet } from "./[turnId]"

vi.mock("../../../utils/auth", () => ({ getSessionUser: vi.fn() }))
vi.mock("../../../utils/cors", () => ({ getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })) }))
vi.mock("../../../utils/rate-limit", () => ({ isRateLimited: vi.fn() }))

import * as auth from "../../../utils/auth"
import * as rateLimit from "../../../utils/rate-limit"

const turn = {
  user_id: "user-1", turn_id: "turn-1", session_id: "session-1", draft_id: "draft-1",
  status: "waiting_user", request_hash: "a".repeat(64), cancel_requested: 0,
  compile_attempts: 0, last_event_id: 4, created_at: 1, updated_at: 2,
}

function makeContext(firstValues: unknown[] = [turn, { draft_id: "draft-1", messages: JSON.stringify([{ role: "user", content: "Hello" }]) }]) {
  const first = vi.fn()
  for (const value of firstValues) first.mockResolvedValueOnce(value)
  const bind = vi.fn(() => ({ first }))
  const db = { prepare: vi.fn(() => ({ bind })) } as unknown as D1Database
  return {
    request: new Request("https://example.com/api/sessions/session-1/turns/turn-1"),
    env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
    data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
    params: { id: "session-1", turnId: "turn-1" },
  } as any
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "user-1" } } as any)
})

describe("agent turn recovery endpoint", () => {
  it("returns durable turn state and stable message IDs", async () => {
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json() as { turn: { status: string }; messages: Array<{ id: string }> }
    expect(body.turn.status).toBe("waiting_user")
    expect(body.messages[0]?.id).toMatch(/^legacy-message-0-/)
  })

  it("does not reveal a missing turn", async () => {
    const response = await onRequestGet(makeContext([null]))
    expect(response.status).toBe(404)
    expect((await response.json() as { code: string }).code).toBe("TURN_NOT_FOUND")
  })
})
