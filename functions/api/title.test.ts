// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequest } from "./title"

const { runAiChainMock, generateDocumentTitleWithGeminiMock } = vi.hoisted(() => ({
  runAiChainMock: vi.fn(),
  generateDocumentTitleWithGeminiMock: vi.fn(),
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

vi.mock("./agent/title-generator", () => ({
  generateDocumentTitleWithGemini: generateDocumentTitleWithGeminiMock,
}))

import { getSessionUser } from "./utils/auth"
import * as rateLimit from "./utils/rate-limit"
import { NoAiServiceConfiguredError, AllProvidersFailedError } from "./utils/ai-chain"

const AUTHENTICATED = { user: { id: "u1", email: "a@b.com", name: "User" } } as any

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function makePostRequest(body: unknown) {
  return new Request("https://example.com/api/title", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  const defaultEnv: Record<string, unknown> = {
    DB: { prepare: vi.fn() } as unknown as D1Database,
    GROQ_API_KEY: "groq-key",
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: makePostRequest({ snippets: [{ kind: "text", text: "Quantum entanglement overview" }] }),
    env: mergedEnv,
    data: { logger },
    params: {},
    ...restOverrides,
  } as any
}

describe("auto-title endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    runAiChainMock.mockResolvedValue({ text: "Quantum Computing", provider: "groq" })
  })

  describe("transport", () => {
    it("returns 200 with CORS headers for OPTIONS", async () => {
      const ctx = makeContext({
        request: new Request("https://example.com/api/title", { method: "OPTIONS" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*")
    })

    it("returns 405 for non-POST methods", async () => {
      const ctx = makeContext({
        request: new Request("https://example.com/api/title", { method: "GET" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(405)
    })
  })

  describe("auth and rate limiting", () => {
    it("returns 401 when not authenticated", async () => {
      vi.mocked(getSessionUser).mockResolvedValueOnce(null)
      const response = await onRequest(makeContext())
      expect(response.status).toBe(401)
    })

    it("returns 429 when rate limited by user id", async () => {
      vi.mocked(getSessionUser).mockResolvedValue(AUTHENTICATED)
      vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(429)
      expect(rateLimit.isRateLimited).toHaveBeenCalledWith(expect.any(Object), "u1", 30, 60, "auto-title")
    })
  })

  describe("validation", () => {
    beforeEach(() => {
      vi.mocked(getSessionUser).mockResolvedValue(AUTHENTICATED)
    })

    it("returns 400 for invalid JSON body", async () => {
      const ctx = makeContext({
        request: new Request("https://example.com/api/title", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{not json",
        }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(400)
    })

    it("returns 400 when snippets is missing", async () => {
      const ctx = makeContext({ request: makePostRequest({}) })
      const response = await onRequest(ctx)
      expect(response.status).toBe(400)
    })

    it("returns 400 when snippets is not an array", async () => {
      const ctx = makeContext({ request: makePostRequest({ snippets: "nope" }) })
      const response = await onRequest(ctx)
      expect(response.status).toBe(400)
    })

    it("returns 400 when snippets is empty", async () => {
      const ctx = makeContext({ request: makePostRequest({ snippets: [] }) })
      const response = await onRequest(ctx)
      expect(response.status).toBe(400)
    })

    it("returns 400 when all snippet texts are empty", async () => {
      const ctx = makeContext({
        request: makePostRequest({ snippets: [{ kind: "text", text: "  " }, { kind: "image", text: "" }] }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(400)
    })

    it("returns 400 when snippet items are malformed", async () => {
      const ctx = makeContext({
        request: makePostRequest({ snippets: [42, null, { kind: "image" }] }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(400)
    })

    it("does not call the chain when validation fails", async () => {
      const ctx = makeContext({ request: makePostRequest({ snippets: [] }) })
      await onRequest(ctx)
      expect(runAiChainMock).not.toHaveBeenCalled()
    })
  })

  describe("AI completion", () => {
    beforeEach(() => {
      vi.mocked(getSessionUser).mockResolvedValue(AUTHENTICATED)
    })

    it("cleans the chain response into a title", async () => {
      runAiChainMock.mockResolvedValue({ text: 'Title: "Quantum Computing."', provider: "groq" })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("Quantum Computing")
    })

    it("truncates snippets to 5 and truncates long texts", async () => {
      const snippets = Array.from({ length: 8 }, (_, i) => ({ kind: "text", text: `Snippet ${i + 1}` }))
      snippets[0].text = "x".repeat(1000)
      const ctx = makeContext({ request: makePostRequest({ snippets }) })
      await onRequest(ctx)
      const userContent = runAiChainMock.mock.calls[0][1].userContent as string
      const numbered = userContent.split("\n").filter((line) => /^\d+\. /.test(line))
      expect(numbered).toHaveLength(5)
      expect(userContent).not.toContain("Snippet 6")
      expect(userContent).not.toContain("x".repeat(401))
    })

    it("labels image snippets as image descriptions", async () => {
      const ctx = makeContext({
        request: makePostRequest({ snippets: [{ kind: "image", text: "A bar chart of revenue" }] }),
      })
      await onRequest(ctx)
      const userContent = runAiChainMock.mock.calls[0][1].userContent as string
      expect(userContent).toContain("[image description] A bar chart of revenue")
    })

    it("passes the title system prompt and a max token budget of 40", async () => {
      await onRequest(makeContext())
      const opts = runAiChainMock.mock.calls[0][1]
      expect(opts.systemPrompt).toContain("document title generator")
      expect(opts.maxTokens).toBe(40)
      expect(opts.temperature).toBe(0.3)
      expect(opts.accept).toBeTypeOf("function")
      expect(runAiChainMock.mock.calls[0][0]).toEqual(expect.objectContaining({ GROQ_API_KEY: "groq-key" }))
    })

    it("works when the chain picks gemini", async () => {
      runAiChainMock.mockResolvedValue({ text: "Quantum Computing", provider: "gemini" })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("Quantum Computing")
    })

    it("works when the chain picks openai", async () => {
      runAiChainMock.mockResolvedValue({ text: "Quantum Computing", provider: "openai" })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("Quantum Computing")
    })

    it("returns empty title when the chain returns null", async () => {
      runAiChainMock.mockResolvedValue(null)
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("")
    })

    it("truncates an over-long title to MAX_TITLE_CHARS instead of rejecting it", async () => {
      runAiChainMock.mockResolvedValue({ text: "t".repeat(100), provider: "groq" })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("t".repeat(80))
    })

    it("cuts over-long multi-word titles at a word boundary", async () => {
      const long = Array.from({ length: 20 }, (_, i) => `word${i}`).join(" ")
      runAiChainMock.mockResolvedValue({ text: long, provider: "groq" })
      const response = await onRequest(makeContext())
      const body = await response.json()
      expect(body.title.length).toBeLessThanOrEqual(80)
      expect(body.title).toMatch(/^word\d+( word\d+)*$/)
      expect(body.title).toContain("word11")
      expect(body.title).not.toContain("word12")
    })

    it("rejects unusable titles via the accept predicate", async () => {
      await onRequest(makeContext())
      const accept = runAiChainMock.mock.calls[0][1].accept as (t: string) => boolean
      expect(accept("Quantum Mechanics")).toBe(true)
      expect(accept("report")).toBe(false)
      expect(accept("")).toBe(false)
      expect(accept("I couldn't generate a title from the provided content")).toBe(false)
      expect(accept("Sorry, I can't produce a title for this text.")).toBe(false)
      expect(accept("Here is a title: Quantum Mechanics")).toBe(false)
      expect(accept("I was unable to find a meaningful title")).toBe(false)
      expect(accept("   ")).toBe(false)
    })

    it("returns 503 when no AI service is configured", async () => {
      runAiChainMock.mockRejectedValue(new NoAiServiceConfiguredError())
      const response = await onRequest(makeContext())
      expect(response.status).toBe(503)
      expect(runAiChainMock).toHaveBeenCalled()
    })

    it("returns 500 when the chain fails completely", async () => {
      runAiChainMock.mockRejectedValue(new AllProvidersFailedError("boom"))
      const response = await onRequest(makeContext())
      expect(response.status).toBe(500)
    })

    it("returns 500 on unexpected AI error", async () => {
      runAiChainMock.mockRejectedValue(new Error("boom"))
      const response = await onRequest(makeContext())
      expect(response.status).toBe(500)
    })

    it("generates title from user message alone", async () => {
      runAiChainMock.mockResolvedValue({ text: "Quantum Computing Overview", provider: "groq" })
      const ctx = makeContext({
        request: makePostRequest({ message: "Draft a research paper on quantum computing" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("Quantum Computing Overview")
      const userContent = runAiChainMock.mock.calls[0][1].userContent as string
      expect(userContent).toContain("Draft a research paper on quantum computing")
    })

    it("prioritizes Gemini directly when GEMINI_API_KEY is configured", async () => {
      generateDocumentTitleWithGeminiMock.mockResolvedValueOnce("Gemini Quantum Title")
      const ctx = makeContext({
        env: { GEMINI_API_KEY: "gemini-test-key" },
        request: makePostRequest({ message: "Explain quantum mechanics" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("Gemini Quantum Title")
      expect(generateDocumentTitleWithGeminiMock).toHaveBeenCalledWith(
        expect.objectContaining({ GEMINI_API_KEY: "gemini-test-key" }),
        "Explain quantum mechanics",
        undefined,
        expect.anything(),
      )
      expect(runAiChainMock).not.toHaveBeenCalled()
    })
  })
})
