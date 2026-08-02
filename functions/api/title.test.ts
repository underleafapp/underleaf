// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequest } from "./title"

const { groqCreateMock, geminiGenerateMock, openaiCreateMock } = vi.hoisted(() => ({
  groqCreateMock: vi.fn(),
  geminiGenerateMock: vi.fn(),
  openaiCreateMock: vi.fn(),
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

vi.mock("openai", () => ({
  default: vi.fn((opts: { baseURL?: string } = {}) => ({
    chat: {
      completions: {
        create: (params: unknown) => (opts.baseURL ? groqCreateMock(params) : openaiCreateMock(params)),
      },
    },
  })),
}))

vi.mock("@google/genai", () => ({
  GoogleGenAI: vi.fn(() => ({
    models: {
      generateContent: geminiGenerateMock,
    },
  })),
}))

import { getSessionUser } from "./utils/auth"
import * as rateLimit from "./utils/rate-limit"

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
    groqCreateMock.mockResolvedValue({ choices: [{ message: { content: "Quantum Computing" } }] })
    geminiGenerateMock.mockResolvedValue({ text: "Quantum Computing" })
    openaiCreateMock.mockResolvedValue({ choices: [{ message: { content: "Quantum Computing" } }] })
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
  })

  describe("AI completion", () => {
    beforeEach(() => {
      vi.mocked(getSessionUser).mockResolvedValue(AUTHENTICATED)
    })

    it("returns a cleaned title via Groq", async () => {
      groqCreateMock.mockResolvedValue({ choices: [{ message: { content: "Title: \"Quantum Computing.\"" } }] })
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
      const messages = groqCreateMock.mock.calls[0][0].messages as { role: string; content: string }[]
      const userContent = messages.find((m) => m.role === "user")?.content ?? ""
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
      const messages = groqCreateMock.mock.calls[0][0].messages as { role: string; content: string }[]
      const userContent = messages.find((m) => m.role === "user")?.content ?? ""
      expect(userContent).toContain("[image description] A bar chart of revenue")
    })

    it("falls back to Gemini when GROQ_API_KEY is missing", async () => {
      const ctx = makeContext({
        env: { GROQ_API_KEY: undefined, DB: { prepare: vi.fn() } as unknown as D1Database, GEMINI_API_KEY: "gemini-key" },
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("Quantum Computing")
      expect(geminiGenerateMock).toHaveBeenCalled()
    })

    it("uses OpenAI gpt-5.4-nano when Groq and Gemini keys are absent", async () => {
      const ctx = makeContext({
        env: { GROQ_API_KEY: undefined, DB: { prepare: vi.fn() } as unknown as D1Database, OPENAI_API_KEY: "openai-key" },
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("Quantum Computing")
      expect(openaiCreateMock).toHaveBeenCalledTimes(1)
      const params = openaiCreateMock.mock.calls[0][0]
      expect(params.model).toBe("gpt-5.4-nano")
    })

    it("supports a comma-separated OPENAI_API_KEYS list as the last fallback", async () => {
      const ctx = makeContext({
        env: { GROQ_API_KEY: undefined, DB: { prepare: vi.fn() } as unknown as D1Database, OPENAI_API_KEYS: "oa1,oa2" },
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("Quantum Computing")
      expect(openaiCreateMock).toHaveBeenCalled()
    })

    it("tries OpenAI last when Groq and Gemini both fail", async () => {
      groqCreateMock.mockRejectedValue(new Error("groq down"))
      geminiGenerateMock.mockRejectedValue(new Error("gemini down"))
      const ctx = makeContext({
        env: {
          DB: { prepare: vi.fn() } as unknown as D1Database,
          GROQ_API_KEY: "groq-key",
          GEMINI_API_KEY: "gemini-key",
          OPENAI_API_KEY: "openai-key",
        },
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("Quantum Computing")
      expect(openaiCreateMock).toHaveBeenCalled()
    })

    it("falls through to OpenAI when Groq returns a generic title", async () => {
      groqCreateMock.mockResolvedValue({ choices: [{ message: { content: "report" } }] })
      const ctx = makeContext({
        env: {
          DB: { prepare: vi.fn() } as unknown as D1Database,
          GROQ_API_KEY: "groq-key",
          OPENAI_API_KEY: "openai-key",
        },
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("Quantum Computing")
      expect(openaiCreateMock).toHaveBeenCalled()
    })

    it("returns empty title when the model returns a generic title", async () => {
      groqCreateMock.mockResolvedValue({ choices: [{ message: { content: "report" } }] })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("")
    })

    it("truncates an over-long title to MAX_TITLE_CHARS instead of rejecting it", async () => {
      groqCreateMock.mockResolvedValue({ choices: [{ message: { content: "t".repeat(100) } }] })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("t".repeat(80))
    })

    it("cuts over-long multi-word titles at a word boundary", async () => {
      const long = Array.from({ length: 20 }, (_, i) => `word${i}`).join(" ")
      groqCreateMock.mockResolvedValue({ choices: [{ message: { content: long } }] })
      const response = await onRequest(makeContext())
      const body = await response.json()
      expect(body.title.length).toBeLessThanOrEqual(80)
      expect(body.title).toMatch(/^word\d+( word\d+)*$/)
      expect(body.title).toContain("word11")
      expect(body.title).not.toContain("word12")
    })

    it("returns empty title when the model returns only whitespace", async () => {
      groqCreateMock.mockResolvedValue({ choices: [{ message: { content: "   " } }] })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("")
    })

    it("returns empty title when the model refuses with a sentence", async () => {
      groqCreateMock.mockResolvedValue({
        choices: [{ message: { content: "I couldn't generate a title from the provided content" } }],
      })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("")
    })

    it("returns empty title when the model apologizes", async () => {
      groqCreateMock.mockResolvedValue({
        choices: [{ message: { content: "Sorry, I can't produce a title for this text." } }],
      })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("")
    })

    it("returns empty title when the model prefixes with 'here is a title'", async () => {
      groqCreateMock.mockResolvedValue({
        choices: [{ message: { content: "Here is a title: Quantum Mechanics" } }],
      })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("")
    })

    it("returns empty title when the model says it was unable mid-sentence", async () => {
      groqCreateMock.mockResolvedValue({
        choices: [{ message: { content: "I was unable to find a meaningful title" } }],
      })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.title).toBe("")
    })

    it("returns 503 when no AI service is configured", async () => {
      const ctx = makeContext({
        env: { DB: { prepare: vi.fn() } as unknown as D1Database, GROQ_API_KEY: undefined },
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(503)
    })

    it("returns 500 on unexpected AI error", async () => {
      groqCreateMock.mockRejectedValue(new Error("boom"))
      const response = await onRequest(makeContext())
      expect(response.status).toBe(500)
    })
  })
})
