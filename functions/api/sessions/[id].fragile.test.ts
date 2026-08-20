// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestGet, onRequestPatch } from "./[id]"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
  json: vi.fn((data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  })),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function chainableDb() {
  const firstMock = vi.fn().mockResolvedValue(null)
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: runMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    db: { prepare: prepareMock } as unknown as D1Database,
    firstMock,
    runMock,
    bindMock,
    prepareMock,
  }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  const { db } = chainableDb()
  const defaultEnv = {
    DB: db,
    AGENT_SESSIONS: {} as KVNamespace,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/sessions/s1"),
    env: mergedEnv,
    data: { logger },
    params: { id: "s1" },
    waitUntil: vi.fn(),
    ...restOverrides,
  } as any
}

function makePatchRequest(body: unknown) {
  return new Request("https://example.com/api/sessions/s1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

function persistedRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "s1",
    user_id: "u1",
    title: "Session",
    draft_id: "d1",
    messages: "[]",
    blocks: "[]",
    pdf_options: "{}",
    block_defaults: null,
    status: "active",
    updated_at: 1000,
    ...overrides,
  }
}

describe("session API fragile persisted-state edges", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: {
        id: "u1",
        email: "t@t.com",
        name: "T",
        plan: "free",
        avatar_url: null,
        dodo_customer_id: null,
        created_at: Date.now(),
        updated_at: Date.now(),
      },
      session: { id: "sess_1" },
    } as any)
  })

  it("normalizes null, malformed, and wrong-shape JSON columns on GET", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(persistedRow({
      messages: null,
      blocks: JSON.stringify({ not: "an array" }),
      pdf_options: JSON.stringify(["not", "an", "object"]),
      block_defaults: "{broken",
    }))

    const response = await onRequestGet(makeContext({ env: { DB: db } }))
    expect(response.status).toBe(200)

    const body = await response.json()
    expect(body.messages).toEqual([])
    expect(body.blocks).toEqual([])
    expect(body.pdfOptions).toEqual({})
    expect(body.blockDefaults).toBeUndefined()
  })

  it("falls back to x-user-id when session auth lookup itself fails", async () => {
    vi.mocked(auth.getSessionUser).mockRejectedValue(new Error("auth backend unavailable"))
    const { db, firstMock, bindMock } = chainableDb()
    firstMock.mockResolvedValue(persistedRow({ user_id: "anon-1" }))

    const request = new Request("https://example.com/api/sessions/s1", {
      headers: { "x-user-id": "anon-1" },
    })
    const response = await onRequestGet(makeContext({ env: { DB: db }, request }))

    expect(response.status).toBe(200)
    expect(bindMock).toHaveBeenCalledWith("anon-1", "s1")
  })

  it("rejects JSON null instead of throwing while reading PATCH fields", async () => {
    const { db, prepareMock } = chainableDb()
    const response = await onRequestPatch(makeContext({
      env: { DB: db },
      request: makePatchRequest(null),
    }))

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: "Invalid request body" })
    expect(prepareMock).not.toHaveBeenCalled()
  })

  it("rejects a top-level JSON array for PATCH", async () => {
    const response = await onRequestPatch(makeContext({ request: makePatchRequest([]) }))
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: "Invalid request body" })
  })

  it("returns 400 for malformed PATCH JSON before touching the database", async () => {
    const { db, prepareMock } = chainableDb()
    const request = new Request("https://example.com/api/sessions/s1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: "{broken",
    })

    const response = await onRequestPatch(makeContext({ env: { DB: db }, request }))
    expect(response.status).toBe(400)
    expect(prepareMock).not.toHaveBeenCalled()
  })

  it("heals malformed persisted blocks and pdf options during an unrelated PATCH", async () => {
    const { db, firstMock, bindMock, runMock } = chainableDb()
    firstMock.mockResolvedValue(persistedRow({
      blocks: "{broken",
      pdf_options: "not-json",
    }))

    const response = await onRequestPatch(makeContext({
      env: { DB: db },
      request: makePatchRequest({ title: "Renamed" }),
    }))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.title).toBe("Renamed")
    expect(body.blocks).toEqual([])
    expect(body.pdfOptions).toEqual({})
    expect(runMock).toHaveBeenCalledOnce()
    expect(bindMock).toHaveBeenLastCalledWith(
      "Renamed",
      "[]",
      "{}",
      "active",
      expect.any(Number),
      "u1",
      "s1",
    )
  })

  it("does not replace object pdf options with an array-shaped payload", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(persistedRow({
      pdf_options: JSON.stringify({ pageNumbers: true }),
    }))

    const response = await onRequestPatch(makeContext({
      env: { DB: db },
      request: makePatchRequest({ pdfOptions: [] }),
    }))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.pdfOptions).toEqual({ pageNumbers: true })
  })

  it("accepts exactly the maximum number of session blocks", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(persistedRow())
    const blocks = Array.from({ length: 500 }, (_, i) => ({ id: `b${i}` }))

    const response = await onRequestPatch(makeContext({
      env: { DB: db },
      request: makePatchRequest({ blocks }),
    }))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.blocks).toHaveLength(500)
  })
})
