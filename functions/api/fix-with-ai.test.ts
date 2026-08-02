// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequest } from "./fix-with-ai"

const { runAiChainMock } = vi.hoisted(() => ({
  runAiChainMock: vi.fn(),
}))

vi.mock("./utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("./utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

vi.mock("./utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
}))

vi.mock("./utils/ai-chain", () => ({
  runAiChain: runAiChainMock,
  NoAiServiceConfiguredError: class NoAiServiceConfiguredError extends Error {},
  AllProvidersFailedError: class AllProvidersFailedError extends Error {},
}))

import { getSessionUser } from "./utils/auth"
import * as rateLimit from "./utils/rate-limit"
import { NoAiServiceConfiguredError } from "./utils/ai-chain"

const AUTHENTICATED = { user: { id: "u1", email: "a@b.com", name: "User" } } as any

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const defaultEnv: Record<string, unknown> = {
    DB: { prepare: vi.fn() } as unknown as D1Database,
    GEMINI_API_KEY: "gemini-key",
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/fix-with-ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "compilation error", culpritBlocks: [], blocks: [] }),
    }),
    env: mergedEnv,
    data: { logger: mockLogger() },
    params: {},
    ...restOverrides,
  } as any
}

function makeBodyRequest(body: unknown) {
  return new Request("https://example.com/api/fix-with-ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

const FIXES_JSON = JSON.stringify({
  fixes: [{ blockId: "b1", updatedData: { content: "fixed" }, explanation: "fixed it" }],
})

describe("fix-with-ai", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(getSessionUser).mockResolvedValue(AUTHENTICATED)
    runAiChainMock.mockResolvedValue({ text: FIXES_JSON, provider: "gemini" })
  })

  it("returns 200 with CORS headers for OPTIONS", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/fix-with-ai", { method: "OPTIONS" }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })

  it("returns 405 for non-POST methods", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/fix-with-ai", { method: "GET" }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(405)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null)
    const response = await onRequest(makeContext())
    expect(response.status).toBe(401)
  })

  it("rate-limits by user id", async () => {
    const response = await onRequest(makeContext())
    expect(rateLimit.isRateLimited).toHaveBeenCalledWith(expect.any(Object), "u1", 20, 60, "fix-with-ai")
    expect(response.status).toBe(200)
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequest(makeContext())
    expect(response.status).toBe(429)
  })

  it("returns 400 when error message is missing", async () => {
    const ctx = makeContext({ request: makeBodyRequest({}) })
    const response = await onRequest(ctx)
    expect(response.status).toBe(400)
    expect(runAiChainMock).not.toHaveBeenCalled()
  })

  it("passes the error and block details to the chain", async () => {
    const ctx = makeContext({
      request: makeBodyRequest({
        error: "undefined variable",
        culpritBlocks: [{ blockId: "b1", blockType: "math", error: "bad math" }],
        blocks: [{ id: "b1", type: "math", data: { equation: "x =" } }],
      }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    const opts = runAiChainMock.mock.calls[0][1]
    expect(opts.systemPrompt).toContain("fixes compilation errors")
    expect(opts.userContent).toContain("undefined variable")
    expect(opts.userContent).toContain("b1 [math]: bad math")
    expect(opts.userContent).toContain('b1 [math]: {"equation":"x ="}')
    expect(opts.maxTokens).toBe(8000)
    expect(runAiChainMock.mock.calls[0][0]).toEqual(expect.objectContaining({ GEMINI_API_KEY: "gemini-key" }))
  })

  it("parses JSON fixes from the chain response", async () => {
    const response = await onRequest(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.fixes).toEqual([
      { blockId: "b1", updatedData: { content: "fixed" }, explanation: "fixed it" },
    ])
  })

  it("strips markdown code fences around the JSON", async () => {
    runAiChainMock.mockResolvedValue({ text: `\`\`\`json\n${FIXES_JSON}\n\`\`\``, provider: "groq" })
    const response = await onRequest(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.fixes).toHaveLength(1)
  })

  it("normalizes fix field aliases", async () => {
    runAiChainMock.mockResolvedValue({
      text: JSON.stringify({ fixes: [{ block_id: "b2", updated_data: { content: "x" }, message: "ok" }] }),
      provider: "gemini",
    })
    const response = await onRequest(makeContext())
    const body = await response.json()
    expect(body.fixes).toEqual([{ blockId: "b2", updatedData: { content: "x" }, explanation: "ok" }])
  })

  it("drops fixes missing a blockId or updatedData", async () => {
    runAiChainMock.mockResolvedValue({
      text: JSON.stringify({ fixes: [
        { blockId: "b1", updatedData: { content: "x" }, explanation: "ok" },
        { blockId: "", updatedData: { content: "x" } },
        { blockId: "b3" },
      ] }),
      provider: "gemini",
    })
    const response = await onRequest(makeContext())
    const body = await response.json()
    expect(body.fixes).toHaveLength(1)
  })

  it("returns global errors untouched", async () => {
    runAiChainMock.mockResolvedValue({ text: JSON.stringify({ globalError: "syntax" }), provider: "gemini" })
    const response = await onRequest(makeContext())
    const body = await response.json()
    expect(body.globalError).toBe("syntax")
  })

  it("returns 500 when the chain response is not valid JSON", async () => {
    runAiChainMock.mockResolvedValue({ text: "I fixed everything", provider: "groq" })
    const response = await onRequest(makeContext())
    expect(response.status).toBe(500)
    expect((await response.json()).error).toContain("not valid JSON")
  })

  it("returns 500 when the chain response is empty", async () => {
    runAiChainMock.mockResolvedValue(null)
    const response = await onRequest(makeContext())
    expect(response.status).toBe(500)
  })

  it("returns 503 when no AI service is configured", async () => {
    runAiChainMock.mockRejectedValue(new NoAiServiceConfiguredError())
    const response = await onRequest(makeContext())
    expect(response.status).toBe(503)
  })

  it("returns 500 when the chain fails completely", async () => {
    runAiChainMock.mockRejectedValue(new Error("all providers down"))
    const response = await onRequest(makeContext())
    expect(response.status).toBe(500)
    expect((await response.json()).error).toContain("all providers down")
  })
})
