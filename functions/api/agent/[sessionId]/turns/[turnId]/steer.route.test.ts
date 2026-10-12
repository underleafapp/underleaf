// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestPost } from "./steer"

const authMocks = vi.hoisted(() => ({ getSessionUser: vi.fn() }))
vi.mock("../../../../utils/auth", () => ({
  getSessionUser: authMocks.getSessionUser,
  getContextSessionUser: authMocks.getSessionUser,
}))
vi.mock("../../../../utils/cors", () => ({ getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })) }))
vi.mock("../../../../utils/rate-limit", () => ({ isRateLimited: vi.fn() }))
vi.mock("../../../steering", () => ({
  createTurnSteer: vi.fn(),
  getUncommittedSteers: vi.fn(),
}))

import * as auth from "../../../../utils/auth"
import * as rateLimit from "../../../../utils/rate-limit"
import { createTurnSteer } from "../../../steering"

function makeContext(body: Record<string, unknown>, params = { sessionId: "session-1", turnId: "turn-1" }) {
  return {
    request: new Request(`https://example.com/api/agent/${params.sessionId}/turns/${params.turnId}/steer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    env: { DB: {} as D1Database },
    data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
    params,
  } as any
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "user-1" } } as any)
})

describe("agent turn steering route", () => {
  it("forwards canonical input field to createTurnSteer", async () => {
    vi.mocked(createTurnSteer).mockResolvedValue({
      ok: true,
      steer: {
        id: "st-1",
        sessionId: "session-1",
        targetTurnId: "turn-1",
        clientMessageId: "cm-1",
        input: "Make headings bold",
        attachments: [],
        status: "accepted",
        createdAt: 1000,
        updatedAt: 1000,
      },
    })

    const response = await onRequestPost(
      makeContext({
        clientMessageId: "cm-1",
        input: "Make headings bold",
      }),
    )

    expect(response.status).toBe(200)
    expect(createTurnSteer).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        userId: "user-1",
        sessionId: "session-1",
        targetTurnId: "turn-1",
        clientMessageId: "cm-1",
        input: "Make headings bold",
      }),
    )

    const data = (await response.json()) as any
    expect(data.ok).toBe(true)
    expect(data.steer.input).toBe("Make headings bold")
  })

  it("preserves input in 409 TURN_ALREADY_TERMINAL response", async () => {
    vi.mocked(createTurnSteer).mockResolvedValue({
      ok: false,
      reason: "turn_already_terminal",
      input: "Make headings bold",
    })

    const response = await onRequestPost(
      makeContext({
        clientMessageId: "cm-2",
        input: "Make headings bold",
      }),
    )

    expect(response.status).toBe(409)
    const data = (await response.json()) as any
    expect(data.code).toBe("TURN_ALREADY_TERMINAL")
    expect(data.steer.input).toBe("Make headings bold")
    expect(data.steer.clientMessageId).toBe("cm-2")
  })

  it("requires authentication", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPost(
      makeContext({ clientMessageId: "cm-3", input: "Hello" }),
    )
    expect(response.status).toBe(401)
  })
})
