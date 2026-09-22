// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestGet, onRequestPost } from "./[turnId]"

vi.mock("../../../utils/auth", () => ({ getContextSessionUser: vi.fn() }))
vi.mock("../../../utils/cors", () => ({ getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })) }))
vi.mock("../../../utils/rate-limit", () => ({ isRateLimited: vi.fn() }))

import * as auth from "../../../utils/auth"
import * as rateLimit from "../../../utils/rate-limit"

const turn = {
  user_id: "user-1", turn_id: "turn-1", session_id: "session-1", draft_id: "draft-1",
  status: "waiting_user", request_hash: "a".repeat(64), cancel_requested: 0,
  compile_attempts: 0, last_event_id: 4, created_at: 1, updated_at: 2,
}

function makeContext(
  firstValues: unknown[] = [turn],
  allValues: unknown[] = [{ id: "msg-1", turn_id: "turn-1", sequence: 1, role: "user", display_kind: "text", content: "Hello", created_at: 1 }],
) {
  const first = vi.fn()
  for (const value of firstValues) first.mockResolvedValueOnce(value)
  const all = vi.fn().mockResolvedValue({ results: allValues })
  const bind = vi.fn(() => ({ first, all }))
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
  vi.mocked(auth.getContextSessionUser).mockResolvedValue({ user: { id: "user-1" } } as any)
})

describe("agent turn recovery endpoint", () => {
  it("returns durable turn state and stable message IDs", async () => {
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json() as {
      protocolVersion: number
      sessionId: string
      turnId: string
      draftId: string
      status: string
      messages: Array<{ id: string; role: string; content: string }>
    }
    expect(body.protocolVersion).toBe(3)
    expect(body.status).toBe("waiting_user")
    expect(body.sessionId).toBe("session-1")
    expect(body.turnId).toBe("turn-1")
    expect(body.messages[0]?.id).toBe("msg-1")
    expect(body.messages[0]?.role).toBe("user")
  })

  it("does not reveal a missing turn", async () => {
    const response = await onRequestGet(makeContext([null]))
    expect(response.status).toBe(404)
    expect((await response.json() as { code: string }).code).toBe("TURN_NOT_FOUND")
  })

  it("does not expose persisted provider or database error details", async () => {
    const response = await onRequestGet(makeContext([{ ...turn, status: "failed", error_code: "INTERNAL_ERROR", error_message: "SQL password=secret" }]))
    expect(response.status).toBe(200)
    const body = await response.json() as { error?: { code?: string; message?: string } }
    expect(body.error).toEqual({
      code: "INTERNAL_ERROR",
      message: "The agent request failed. Your message is preserved; retry when ready.",
    })
    expect(JSON.stringify(body)).not.toContain("SQL password")
  })

  it("filters malformed persisted resume payload fields before returning them", async () => {
    const response = await onRequestGet(makeContext([{
      ...turn,
      resume_token: "resume-1",
      resume_kind: "answer",
      resume_payload: JSON.stringify({ questionId: { secret: true }, question: 42, options: ["Yes", 7, null], attempt: "2" }),
    }]))
    expect(response.status).toBe(200)
    const body = await response.json() as { resumeState?: Record<string, unknown> }
    expect(body.resumeState).toEqual({ token: "resume-1", kind: "answer", options: ["Yes"] })
  })

  it("acknowledges turn snapshot application", async () => {
    const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const bind = vi.fn(() => ({ run }))
    const db = { prepare: vi.fn(() => ({ bind })) } as unknown as D1Database
    const ctx = {
      request: new Request("https://example.com/api/sessions/session-1/turns/turn-1", { method: "POST" }),
      env: { DB: db },
      data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
      params: { id: "session-1", turnId: "turn-1" },
    } as any
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json() as { ok: boolean; acknowledged: boolean }
    expect(body.ok).toBe(true)
    expect(body.acknowledged).toBe(true)
  })

  it("rate limits repeated acknowledgement writes", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValueOnce({ limited: true, retryAfter: 9 })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(429)
    expect(await response.json()).toMatchObject({ error: "Rate limit exceeded", retryAfter: 9 })
  })

  it("treats a repeated acknowledgement as successful", async () => {
    const run = vi.fn().mockResolvedValue({ meta: { changes: 0 } })
    const first = vi.fn().mockResolvedValue({ status: "completed", acknowledged_at: 123 })
    const bind = vi.fn(() => ({ run, first }))
    const db = { prepare: vi.fn(() => ({ bind })) } as unknown as D1Database
    const ctx = {
      request: new Request("https://example.com/api/sessions/session-1/turns/turn-1", { method: "POST" }),
      env: { DB: db },
      data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
      params: { id: "session-1", turnId: "turn-1" },
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, acknowledged: true })
    expect(first).toHaveBeenCalledOnce()
  })

  it("keeps acknowledgement false for a non-completed turn", async () => {
    const run = vi.fn().mockResolvedValue({ meta: { changes: 0 } })
    const first = vi.fn().mockResolvedValue({ status: "running", acknowledged_at: null })
    const bind = vi.fn(() => ({ run, first }))
    const db = { prepare: vi.fn(() => ({ bind })) } as unknown as D1Database
    const ctx = {
      request: new Request("https://example.com/api/sessions/session-1/turns/turn-1", { method: "POST" }),
      env: { DB: db },
      data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
      params: { id: "session-1", turnId: "turn-1" },
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, acknowledged: false })
  })
})
