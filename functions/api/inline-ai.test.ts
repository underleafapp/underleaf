// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequest, sanitizeMathResult, sanitizeMermaidResult } from "./inline-ai"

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
    runAiChainMock.mockResolvedValue({ text: "Corrected text", provider: "groq" })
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
      vi.mocked(getSessionUser).mockResolvedValue(AUTHENTICATED)
      vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(429)
      expect(rateLimit.isRateLimited).toHaveBeenCalledWith(expect.any(Object), "u1", 30, 60, "inline-ai")
    })
  })

  describe("validation", () => {
    beforeEach(() => {
      vi.mocked(getSessionUser).mockResolvedValue(AUTHENTICATED)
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

    it("returns 400 for a null or incorrectly typed request body", async () => {
      const nullBody = await onRequest(makeContext({
        request: new Request("https://example.com/api/inline-ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "null",
        }),
      }))
      expect(nullBody.status).toBe(400)

      const wrongType = await onRequest(makeContext({
        request: makePostRequest({ text: { value: "hello" }, action: "grammar" }),
      }))
      expect(wrongType.status).toBe(400)
      expect(runAiChainMock).not.toHaveBeenCalled()
    })

    it("rejects prototype properties and unknown contexts instead of silently using text", async () => {
      const prototypeAction = await onRequest(makeContext({
        request: makePostRequest({ text: "hello", action: "toString" }),
      }))
      expect(prototypeAction.status).toBe(400)

      const unknownContext = await onRequest(makeContext({
        request: makePostRequest({ text: "hello", action: "grammar", context: "unknown" }),
      }))
      expect(unknownContext.status).toBe(400)
      expect(runAiChainMock).not.toHaveBeenCalled()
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

    it("does not call the chain when validation fails", async () => {
      const ctx = makeContext({
        request: makePostRequest({ text: "hello", action: "invalid" }),
      })
      await onRequest(ctx)
      expect(runAiChainMock).not.toHaveBeenCalled()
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

  describe("sanitizeMermaidResult", () => {
    it("passes clean mermaid through unchanged", () => {
      expect(sanitizeMermaidResult("flowchart LR\n  A --> B")).toBe("flowchart LR\n  A --> B")
    })

    it("strips mermaid code fences with a language tag", () => {
      expect(sanitizeMermaidResult("```mermaid\nflowchart LR\n  A --> B\n```")).toBe("flowchart LR\n  A --> B")
    })

    it("strips bare code fences", () => {
      expect(sanitizeMermaidResult("```\nflowchart LR\n  A --> B\n```")).toBe("flowchart LR\n  A --> B")
    })

    it("strips code fences without a trailing newline", () => {
      expect(sanitizeMermaidResult("```mermaid\nflowchart LR\n  A --> B```")).toBe("flowchart LR\n  A --> B")
    })

    it("drops prose appended after the closing fence", () => {
      expect(sanitizeMermaidResult("```mermaid\nflowchart LR\n  A --> B\n```\nHere is your diagram!")).toBe("flowchart LR\n  A --> B")
    })

    it("strips tilde fences", () => {
      expect(sanitizeMermaidResult("~~~mermaid\nflowchart LR\n  A --> B\n~~~")).toBe("flowchart LR\n  A --> B")
    })

    it("strips single-backtick fences", () => {
      expect(sanitizeMermaidResult("`mermaid\nflowchart LR\n  A --> B\n`")).toBe("flowchart LR\n  A --> B")
    })

    it("strips single-backtick fences glued to the last line", () => {
      expect(sanitizeMermaidResult("`mermaid\nflowchart LR\n  A --> B`")).toBe("flowchart LR\n  A --> B")
    })

    it("strips fences with leading whitespace after trimming", () => {
      expect(sanitizeMermaidResult("  ```mermaid\nflowchart LR\n  A --> B\n```  ")).toBe("flowchart LR\n  A --> B")
    })

    it("leaves interior backticks untouched", () => {
      const source = "flowchart LR\n  A --> B\n  B -->|`x`| C"
      expect(sanitizeMermaidResult(source)).toBe(source)
    })

    it("returns an empty string for an empty diagram", () => {
      expect(sanitizeMermaidResult("```mermaid\n```")).toBe("")
    })
  })

  describe("AI completion", () => {
    beforeEach(() => {
      vi.mocked(getSessionUser).mockResolvedValue(AUTHENTICATED)
    })

    it("returns the chain result", async () => {
      runAiChainMock.mockResolvedValue({ text: "Corrected text", provider: "groq" })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.result).toBe("Corrected text")
    })

    it("passes the action system prompt and user text to the chain", async () => {
      await onRequest(makeContext({
        request: makePostRequest({ text: "helo", action: "grammar" }),
      }))
      const opts = runAiChainMock.mock.calls[0][1]
      expect(opts.systemPrompt).toContain("Fix all grammar, spelling, punctuation")
      expect(opts.userContent).toBe("helo")
      expect(opts.maxTokens).toBe(4000)
      expect(opts.temperature).toBe(0.3)
      expect(runAiChainMock.mock.calls[0][0]).toEqual(expect.objectContaining({ GROQ_API_KEY: "groq-key" }))
    })

    it("passes code action prompts with the code context instruction", async () => {
      await onRequest(makeContext({
        request: makePostRequest({ text: "def f():\n  return 1", action: "optimize", context: "code" }),
      }))
      const opts = runAiChainMock.mock.calls[0][1]
      expect(opts.systemPrompt).toContain("Optimize the following code")
      expect(opts.systemPrompt).toContain("ONLY the raw code")
      expect(opts.userContent).toBe("def f():\n  return 1")
    })

    it("passes custom prompts and context instructions through", async () => {
      await onRequest(makeContext({
        request: makePostRequest({ text: "", action: "custom", prompt: "make it punchier", context: "text" }),
      }))
      const opts = runAiChainMock.mock.calls[0][1]
      expect(opts.systemPrompt).toBe("")
      expect(opts.userContent).toBe("make it punchier")
    })

    it("combines custom prompts with context instructions when text is present", async () => {
      await onRequest(makeContext({
        request: makePostRequest({ text: "some text", action: "custom", prompt: "make it punchier", context: "code" }),
      }))
      const opts = runAiChainMock.mock.calls[0][1]
      expect(opts.systemPrompt).toContain("make it punchier")
      expect(opts.systemPrompt).toContain("source code")
      expect(opts.userContent).toBe("some text")
    })

    it("passes mermaid context instructions through for custom prompts", async () => {
      await onRequest(makeContext({
        request: makePostRequest({ text: "flowchart LR\n  A --> B", action: "custom", prompt: "add error handling", context: "mermaid" }),
      }))
      const opts = runAiChainMock.mock.calls[0][1]
      expect(opts.systemPrompt).toContain("add error handling")
      expect(opts.systemPrompt).toContain("Mermaid DSL")
      expect(opts.userContent).toBe("flowchart LR\n  A --> B")
    })

    it("generates a diagram from a prompt when text is empty", async () => {
      runAiChainMock.mockResolvedValue({ text: "flowchart LR\n  A[Start] --> B[End]", provider: "groq" })
      const response = await onRequest(makeContext({
        request: makePostRequest({ text: "", action: "custom", prompt: "signup flow", context: "mermaid" }),
      }))
      expect(response.status).toBe(200)
      const opts = runAiChainMock.mock.calls[0][1]
      expect(opts.systemPrompt).toContain("Mermaid DSL")
      expect(opts.userContent).toBe("signup flow")
      const body = await response.json()
      expect(body.result).toBe("flowchart LR\n  A[Start] --> B[End]")
    })

    it("strips mermaid code fences from output", async () => {
      runAiChainMock.mockResolvedValue({
        text: "```mermaid\nflowchart LR\n  A --> B\n```",
        provider: "groq",
      })
      const response = await onRequest(makeContext({
        request: makePostRequest({ text: "flowchart LR\n  A --> B", action: "custom", prompt: "simplify", context: "mermaid" }),
      }))
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.result).toBe("flowchart LR\n  A --> B")
    })

    it("generates math from a prompt when text is empty", async () => {
      runAiChainMock.mockResolvedValue({ text: "x = frac(-b +- sqrt(b^2 - 4ac), 2a)", provider: "groq" })
      const response = await onRequest(makeContext({
        request: makePostRequest({ text: "", action: "custom", prompt: "quadratic formula", context: "math" }),
      }))
      expect(response.status).toBe(200)
      const opts = runAiChainMock.mock.calls[0][1]
      expect(opts.systemPrompt).toContain("Typst math expression")
      expect(opts.userContent).toBe("quadratic formula")
      const body = await response.json()
      expect(body.result).toBe("x = frac(-b +- sqrt(b^2 - 4ac), 2a)")
    })

    it("strips $ delimiters from math output", async () => {
      runAiChainMock.mockResolvedValue({ text: "$$x^2 + y^2 = 1$$", provider: "groq" })
      const response = await onRequest(makeContext({
        request: makePostRequest({ text: "", action: "custom", prompt: "unit circle", context: "math" }),
      }))
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.result).toBe("x^2 + y^2 = 1")
    })

    it("returns 400 for custom action with no text and no prompt", async () => {
      const response = await onRequest(makeContext({
        request: makePostRequest({ text: "", action: "custom", context: "math" }),
      }))
      expect(response.status).toBe(400)
    })

    it("returns an empty result when the chain returns null", async () => {
      runAiChainMock.mockResolvedValue(null)
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.result).toBe("")
    })

    it("returns 503 when no AI service is configured", async () => {
      vi.mocked(getSessionUser).mockResolvedValue(AUTHENTICATED)
      runAiChainMock.mockRejectedValue(new NoAiServiceConfiguredError())
      const ctx = makeContext({
        env: { DB: { prepare: vi.fn() } as unknown as D1Database, GROQ_API_KEY: undefined },
        request: makePostRequest({ text: "hello", action: "grammar" }),
      })
      const response = await onRequest(ctx)
      expect(response.status).toBe(503)
    })

    it("returns 500 on unexpected error", async () => {
      runAiChainMock.mockRejectedValue(new Error("boom"))
      const response = await onRequest(makeContext())
      expect(response.status).toBe(500)
    })
  })

  describe("structured contexts", () => {
    beforeEach(() => {
      vi.mocked(getSessionUser).mockResolvedValue(AUTHENTICATED)
    })

    const makeTableRequest = () => makePostRequest({
      text: '{"headers": ["A"], "rows": [["1"]]}',
      action: "grammar",
      context: "table",
    })

    it("returns validated table data", async () => {
      runAiChainMock.mockResolvedValue({ text: '{"headers": ["A", "B"], "rows": [["1", "2"]]}', provider: "groq" })
      const response = await onRequest(makeContext({ request: makeTableRequest() }))
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.data).toEqual({ headers: ["A", "B"], rows: [["1", "2"]] })
      expect(body.result).toBe(JSON.stringify(body.data))
    })

    it("uses an accept predicate and a higher token budget for structured output", async () => {
      runAiChainMock.mockResolvedValue({ text: '{"headers": ["A"], "rows": [["1"]]}', provider: "groq" })
      await onRequest(makeContext({ request: makeTableRequest() }))
      const opts = runAiChainMock.mock.calls[0][1]
      expect(opts.maxTokens).toBe(8000)
      expect(typeof opts.accept).toBe("function")
      expect(opts.accept('{"a": 1}')).toBe(true)
      expect(opts.accept("not json")).toBe(false)
    })

    it("retries once when the first structured response is invalid", async () => {
      runAiChainMock
        .mockResolvedValueOnce({ text: "not json", provider: "groq" })
        .mockResolvedValueOnce({ text: '{"headers": ["A", "B"], "rows": [["1", "2"]]}', provider: "groq" })
      const response = await onRequest(makeContext({ request: makeTableRequest() }))
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.data).toEqual({ headers: ["A", "B"], rows: [["1", "2"]] })
      expect(runAiChainMock).toHaveBeenCalledTimes(2)
      const retryOpts = runAiChainMock.mock.calls[1][1]
      expect(retryOpts.userContent).toContain("invalid")
    })

    it("returns 422 when structured output stays invalid after retry", async () => {
      runAiChainMock.mockResolvedValue({ text: "not json", provider: "groq" })
      const response = await onRequest(makeContext({ request: makeTableRequest() }))
      expect(response.status).toBe(422)
      expect(runAiChainMock).toHaveBeenCalledTimes(2)
      const body = await response.json()
      expect(body.error).toContain("invalid table data")
      expect(body.detail).toBeUndefined()
    })

    it("returns 422 when the chain returns no usable text", async () => {
      runAiChainMock.mockResolvedValue(null)
      const response = await onRequest(makeContext({ request: makeTableRequest() }))
      expect(response.status).toBe(422)
      const body = await response.json()
      expect(body.detail).toBeUndefined()
    })

    it("returns 422 when chart data fails validation", async () => {
      runAiChainMock.mockResolvedValue({
        text: '{"title": "", "labels": ["a", "b"], "datasets": [{"label": "s", "data": [1]}]}',
        provider: "groq",
      })
      const response = await onRequest(makeContext({
        request: makePostRequest({
          text: '{"title": "", "labels": ["a"], "datasets": [{"label": "s", "data": [1]}]}',
          action: "custom",
          prompt: "add a month",
          context: "chart",
        }),
      }))
      expect(response.status).toBe(422)
      const body = await response.json()
      expect(body.detail).toBeUndefined()
    })

    it("strips code fences from structured output", async () => {
      runAiChainMock.mockResolvedValue({
        text: '```json\n{"headers": ["A"], "rows": [["1"]]}\n```',
        provider: "groq",
      })
      const response = await onRequest(makeContext({ request: makeTableRequest() }))
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.data).toEqual({ headers: ["A"], rows: [["1"]] })
    })

    it("returns 400 for structured context with malformed input JSON", async () => {
      const response = await onRequest(makeContext({
        request: makePostRequest({ text: "{not json", action: "grammar", context: "table" }),
      }))
      expect(response.status).toBe(400)
      expect(runAiChainMock).not.toHaveBeenCalled()
    })

    it("rejects structured input JSON that has the wrong shape", async () => {
      const response = await onRequest(makeContext({
        request: makePostRequest({
          text: '{"headers": ["A"], "rows": [[1]]}',
          action: "grammar",
          context: "table",
        }),
      }))
      expect(response.status).toBe(400)
      expect(runAiChainMock).not.toHaveBeenCalled()
    })
  })
})
