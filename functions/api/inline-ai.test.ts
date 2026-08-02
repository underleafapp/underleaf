// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequest, sanitizeMathResult } from "./inline-ai"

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

  describe("auth enforcement & rate limiting", () => {
    it("returns 401 when not authenticated", async () => {
      vi.mocked(getSessionUser).mockResolvedValueOnce(null)
      const response = await onRequest(makeContext())
      expect(response.status).toBe(401)
    })

    it("returns 429 when rate limited by user id", async () => {
      vi.mocked(getSessionUser).mockResolvedValue({
        user: { id: "u1", email: "a@b.com", name: "User" },
      } as any)
      vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(429)
      expect(rateLimit.isRateLimited).toHaveBeenCalledWith(expect.any(Object), "u1", 30, 60, "inline-ai")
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

    it("returns 400 when text exceeds the character limit", async () => {
      const ctx = makeContext({
        request: makePostRequest({ text: "x".repeat(33_000), action: "grammar" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(400)
    })
  })

  describe("sanitizeMathResult", () => {
    it("passes clean math through unchanged", () => {
      expect(sanitizeMathResult("x^2 + y^2 = z^2")).toBe("x^2 + y^2 = z^2")
    })

    it("strips inline $ delimiters", () => {
      expect(sanitizeMathResult("$x^2 + y^2$")).toBe("x^2 + y^2")
    })

    it("strips display $$ delimiters", () => {
      expect(sanitizeMathResult("$$x^2 + y^2$$")).toBe("x^2 + y^2")
    })

    it("strips LaTeX inline delimiters", () => {
      expect(sanitizeMathResult("\\(x^2\\)")).toBe("x^2")
    })

    it("strips LaTeX display delimiters", () => {
      expect(sanitizeMathResult("\\[x^2\\]")).toBe("x^2")
    })

    it("leaves math with multiple $ segments untouched", () => {
      expect(sanitizeMathResult("$x$ = $y$")).toBe("$x$ = $y$")
    })

    it("strips markdown code fences with language tag", () => {
      expect(sanitizeMathResult("```typst\nx^2 + y^2\n```")).toBe("x^2 + y^2")
    })

    it("strips result labels", () => {
      expect(sanitizeMathResult("Typst: x^2")).toBe("x^2")
      expect(sanitizeMathResult("Equation: x^2")).toBe("x^2")
    })

    it("strips labels before and after delimiters", () => {
      expect(sanitizeMathResult("Typst: $x^2$")).toBe("x^2")
      expect(sanitizeMathResult("$x^2$ (answer)")).toBe("$x^2$ (answer)")
    })
  })

  describe("math mode", () => {
    beforeEach(() => {
      vi.mocked(getSessionUser).mockResolvedValue({
        user: { id: "u1", email: "a@b.com", name: "User" },
      } as any)
    })

    it("generates math from a prompt when text is empty", async () => {
      const mockCreate = vi.fn().mockResolvedValue({
        choices: [{ message: { content: "x = frac(-b +- sqrt(b^2 - 4ac), 2a)" } }],
      })
      const origImpl = vi.mocked(OpenAI).getMockImplementation()
      vi.mocked(OpenAI).mockImplementation(() => ({ chat: { completions: { create: mockCreate } } }) as any)
      try {
        const response = await onRequest(makeContext({
          request: makePostRequest({ text: "", action: "custom", prompt: "quadratic formula", context: "math" }),
        }))
        expect(response.status).toBe(200)
        expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
          messages: [
            expect.objectContaining({ role: "system", content: expect.stringContaining("Typst math expression") }),
            expect.objectContaining({ role: "user", content: "quadratic formula" }),
          ],
        }))
      } finally {
        vi.mocked(OpenAI).mockImplementation(origImpl!)
      }
    })

    it("strips $ delimiters from math output", async () => {
      const mockCreate = vi.fn().mockResolvedValue({
        choices: [{ message: { content: "$$x^2 + y^2 = 1$$" } }],
      })
      const origImpl = vi.mocked(OpenAI).getMockImplementation()
      vi.mocked(OpenAI).mockImplementation(() => ({ chat: { completions: { create: mockCreate } } }) as any)
      try {
        const response = await onRequest(makeContext({
          request: makePostRequest({ text: "", action: "custom", prompt: "unit circle", context: "math" }),
        }))
        expect(response.status).toBe(200)
        const body = await response.json()
        expect(body.result).toBe("x^2 + y^2 = 1")
      } finally {
        vi.mocked(OpenAI).mockImplementation(origImpl!)
      }
    })

    it("returns 400 for custom action with no text and no prompt", async () => {
      const response = await onRequest(makeContext({
        request: makePostRequest({ text: "", action: "custom", context: "math" }),
      }))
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
