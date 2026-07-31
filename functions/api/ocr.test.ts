// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequest } from "./ocr"

const { openaiCreateMock } = vi.hoisted(() => ({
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
  json: vi.fn((data: unknown, status = 200, headers?: Record<string, string>) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    })
  }),
}))

vi.mock("openai", () => ({
  default: vi.fn(() => ({
    chat: {
      completions: {
        create: openaiCreateMock,
      },
    },
  })),
}))

import { getSessionUser } from "./utils/auth"
import * as rateLimit from "./utils/rate-limit"

function makeContext(overrides: Record<string, unknown> = {}) {
  const defaultEnv: Record<string, unknown> = {
    GEMINI_API_KEY: "test-key",
    OPENAI_API_KEY: "openai-key",
    DB: { prepare: vi.fn() } as unknown as D1Database,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/ocr", {
      method: "POST",
      headers: { "Content-Type": "image/png" },
    }),
    env: mergedEnv,
    data: {},
    params: {},
    waitUntil: vi.fn(),
    ...restOverrides,
  } as any
}

function geminiSuccess(text: string) {
  return {
    ok: true,
    json: vi.fn().mockResolvedValue({
      candidates: [{ content: { parts: [{ text }] } }],
    }),
  }
}

function geminiFailure(status: number, message = "API error") {
  return {
    ok: status < 400,
    status,
    text: vi.fn().mockResolvedValue(message),
  }
}

function openaiSuccess(text: string) {
  return { choices: [{ message: { content: text } }] }
}

describe("onRequest OPTIONS", () => {
  it("returns 200 with CORS headers", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", { method: "OPTIONS" }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
  })
})

describe("onRequest POST", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free" },
      session: { id: "sess_1" },
    } as any)
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 405 for non-POST methods", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", { method: "GET" }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(405)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null)
    const response = await onRequest(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns 429 with Retry-After when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 17 })
    globalThis.fetch = vi.fn()
    const response = await onRequest(makeContext())
    expect(response.status).toBe(429)
    expect(response.headers.get("Retry-After")).toBe("17")
    const body = await response.json()
    expect(body.error).toBe("Too many requests")
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("returns 400 when no file provided in form-data", async () => {
    const formData = new FormData()
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", {
        method: "POST",
        body: formData,
      }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toBe("No file provided")
  })

  it("returns 413 when file exceeds max size", async () => {
    const file = new File([new Uint8Array(11 * 1024 * 1024)], "test.png", { type: "image/png" })
    const formData = new FormData()
    formData.set("file", file)
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", {
        method: "POST",
        body: formData,
      }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(413)
  })

  it("returns 400 when raw image has non-image content-type", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 500 when no API keys configured", async () => {
    const ctx = makeContext({
      env: {
        GEMINI_API_KEY: undefined,
        GEMINI_API_KEYS: undefined,
        OPENAI_API_KEY: undefined,
        OPENAI_API_KEYS: undefined,
        DB: { prepare: vi.fn() } as unknown as D1Database,
      },
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(500)
  })

  it("processes raw image and returns extracted text", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiSuccess("Extracted text"))
    const ctx = makeContext()
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("Extracted text")
    expect(openaiCreateMock).not.toHaveBeenCalled()
  })

  it("rotates Gemini keys and succeeds on the second key", async () => {
    globalThis.fetch = vi.fn()
      .mockResolvedValueOnce(geminiFailure(503, "overloaded"))
      .mockResolvedValueOnce(geminiSuccess("From second key"))
    const ctx = makeContext({
      env: { GEMINI_API_KEYS: "key1,key2", GEMINI_API_KEY: undefined },
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("From second key")
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
    expect(openaiCreateMock).not.toHaveBeenCalled()
  })

  it("falls back to OpenAI when Gemini returns 503", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
    openaiCreateMock.mockResolvedValue(openaiSuccess("OpenAI text"))
    const response = await onRequest(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("OpenAI text")
    expect(openaiCreateMock).toHaveBeenCalledTimes(1)
    const params = openaiCreateMock.mock.calls[0][0]
    expect(params.model).toBe("gpt-5.4-nano")
    expect(params.messages[0].content).toContain("Extract all text")
    expect(params.messages[1].content[1].image_url.url).toMatch(/^data:image\/png;base64,/)
  })

  it("falls back to OpenAI when Gemini returns 429", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(429, "rate limit exceeded"))
    openaiCreateMock.mockResolvedValue(openaiSuccess("OpenAI text"))
    const response = await onRequest(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("OpenAI text")
    expect(openaiCreateMock).toHaveBeenCalledTimes(1)
  })

  it("falls back to OpenAI when Gemini throws a network error", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("network down"))
    openaiCreateMock.mockResolvedValue(openaiSuccess("OpenAI text"))
    const response = await onRequest(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("OpenAI text")
    expect(openaiCreateMock).toHaveBeenCalledTimes(1)
  })

  it("does not fall back to OpenAI for non-retryable Gemini errors", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(400, "bad request"))
    const response = await onRequest(makeContext())
    expect(response.status).toBe(502)
    const body = await response.json()
    expect(body.detail).toBe("bad request")
    expect(openaiCreateMock).not.toHaveBeenCalled()
  })

  it("returns 502 when Gemini and OpenAI both fail", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
    openaiCreateMock.mockRejectedValue(new Error("openai down"))
    const response = await onRequest(makeContext())
    expect(response.status).toBe(502)
    const body = await response.json()
    expect(body.detail).toBe("openai down")
  })

  it("uses OpenAI directly when no Gemini keys are configured", async () => {
    globalThis.fetch = vi.fn()
    openaiCreateMock.mockResolvedValue(openaiSuccess("OpenAI only text"))
    const ctx = makeContext({
      env: {
        GEMINI_API_KEY: undefined,
        GEMINI_API_KEYS: undefined,
        OPENAI_API_KEYS: "oa1,oa2",
        OPENAI_API_KEY: undefined,
      },
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("OpenAI only text")
    expect(globalThis.fetch).not.toHaveBeenCalled()
    expect(openaiCreateMock).toHaveBeenCalledTimes(1)
  })

  it("rotates OpenAI keys when the first one fails", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
    openaiCreateMock
      .mockRejectedValueOnce(new Error("key1 down"))
      .mockResolvedValueOnce(openaiSuccess("Second OpenAI key"))
    const ctx = makeContext({
      env: {
        GEMINI_API_KEY: undefined,
        GEMINI_API_KEYS: undefined,
        OPENAI_API_KEYS: "oa1,oa2",
        OPENAI_API_KEY: undefined,
      },
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("Second OpenAI key")
    expect(openaiCreateMock).toHaveBeenCalledTimes(2)
  })
})
