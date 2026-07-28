// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequest } from "./inline-ai"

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
  default: vi.fn(() => ({
    chat: {
      completions: {
        create: vi.fn().mockResolvedValue({
          choices: [{ message: { content: "Corrected text" } }],
        }),
      },
    },
  })),
}))

vi.mock("@google/genai", () => ({
  GoogleGenAI: vi.fn(() => ({
    models: {
      generateContent: vi.fn().mockResolvedValue({ text: "Generated response" }),
    },
  })),
}))

import { getSessionUser } from "./utils/auth"
import * as rateLimit from "./utils/rate-limit"
import OpenAI from "openai"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function makePostRequest(body: Record<string, unknown>) {
  return new Request("https://example.com/api/inline-ai", {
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
    request: makePostRequest({ text: "hello", action: "grammar" }),
    env: mergedEnv,
    data: { logger },
    params: {},
    ...restOverrides,
  } as any
}

describe("inline-ai", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  describe("OPTIONS", () => {
    it("returns 200 with CORS headers", async () => {
      const ctx = makeContext({
        request: new Request("https://example.com/api/inline-ai", { method: "OPTIONS" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
    })
  })

  describe("auth enforcement", () => {
    it("returns 401 when not authenticated", async () => {
      vi.mocked(getSessionUser).mockResolvedValueOnce(null)
      const response = await onRequest(makeContext())
      expect(response.status).toBe(401)
    })

    it("returns 429 when rate limited", async () => {
      vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(429)
    })
  })

  describe("validation", () => {
    beforeEach(() => {
      vi.mocked(getSessionUser).mockResolvedValue({
        user: { id: "u1", email: "a@b.com", name: "User" },
      } as any)
    })

    it("returns 405 for non-POST methods", async () => {
      const ctx = makeContext({
        request: new Request("https://example.com/api/inline-ai", { method: "GET" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(405)
    })

    it("returns 400 for invalid action", async () => {
      const ctx = makeContext({
        request: makePostRequest({ text: "hello", action: "invalid" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(400)
    })

    it("returns 400 when text is missing for non-custom action", async () => {
      const ctx = makeContext({
        request: makePostRequest({ action: "grammar" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(400)
    })

    it("returns 400 when text is empty", async () => {
      const ctx = makeContext({
        request: makePostRequest({ text: "", action: "grammar" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(400)
    })
  })

  describe("AI completion", () => {
    beforeEach(() => {
      vi.mocked(getSessionUser).mockResolvedValue({
        user: { id: "u1", email: "a@b.com", name: "User" },
      } as any)
    })

    it("succeeds with GROQ_API_KEY", async () => {
      const mockCreate = vi.fn().mockResolvedValue({
        choices: [{ message: { content: "Corrected text" } }],
      })
      vi.doMock("openai", () => ({
        default: vi.fn(() => ({
          chat: { completions: { create: mockCreate } },
        })),
      }))
      // Use the actual module path pattern — we'll mock the OpenAI constructor
      const ctx = makeContext({
        request: makePostRequest({ text: "helo", action: "grammar" }),
      })
      // Manually monkey-patch OpenAI
      const OpenAI = vi.fn(() => ({
        chat: { completions: { create: mockCreate } },
      }))
      vi.stubGlobal("OpenAI", OpenAI)
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
    })

    it("returns 503 when no AI service is configured", async () => {
      vi.mocked(getSessionUser).mockResolvedValue({
        user: { id: "u1", email: "a@b.com", name: "User" },
      } as any)
      const ctx = makeContext({
        env: { DB: { prepare: vi.fn() } as unknown as D1Database, GROQ_API_KEY: undefined },
        request: makePostRequest({ text: "hello", action: "grammar" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(503)
    })

    it("returns 500 on unexpected error", async () => {
      vi.mocked(getSessionUser).mockResolvedValue({
        user: { id: "u1", email: "a@b.com", name: "User" },
      } as any)
      const ctx = makeContext({ request: makePostRequest({ text: "hello", action: "grammar" }) })
      const origImpl = vi.mocked(OpenAI).getMockImplementation()
      vi.mocked(OpenAI).mockImplementation(() => {
        throw new Error("Constructor error")
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(500)
      vi.mocked(OpenAI).mockImplementation(origImpl!)
    })
  })
})
