// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequest } from "./ocr"

const { openaiCreateMock, reserveBudgetMock, releaseBudgetMock, settleBudgetMock, getBudgetRetryAfterMock } = vi.hoisted(() => ({
  openaiCreateMock: vi.fn(),
  reserveBudgetMock: vi.fn(),
  releaseBudgetMock: vi.fn(),
  settleBudgetMock: vi.fn(),
  getBudgetRetryAfterMock: vi.fn(() => 3600),
}))

vi.mock("./utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("./utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

vi.mock("./utils/budget", () => ({
  reserveBudget: reserveBudgetMock,
  releaseBudget: releaseBudgetMock,
  settleBudget: settleBudgetMock,
  getBudgetRetryAfter: getBudgetRetryAfterMock,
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
import * as budget from "./utils/budget"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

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
    data: { logger: mockLogger() },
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
    reserveBudgetMock.mockResolvedValue({
      totalReserved: true,
      freeReserved: true,
      userReserved: true,
      premiumDailyReserved: false,
      freeWeeklyReserved: true,
    })
    releaseBudgetMock.mockResolvedValue(undefined)
    settleBudgetMock.mockResolvedValue(undefined)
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

  it("rate-limits by authenticated user id, not IP", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    globalThis.fetch = vi.fn().mockResolvedValue(geminiSuccess("text"))
    await onRequest(makeContext())
    expect(rateLimit.isRateLimited).toHaveBeenCalledWith(expect.any(Object), "u1", 30, 60, "ocr")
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

  it("rejects a text multipart field named file without attempting file methods", async () => {
    const formData = new FormData()
    formData.set("file", "not-a-file")
    const response = await onRequest(makeContext({
      request: new Request("https://example.com/api/ocr", { method: "POST", body: formData }),
    }))
    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe("No file provided")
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

  it("returns 400 when multipart file has unsupported type", async () => {
    globalThis.fetch = vi.fn()
    const file = new File([new Uint8Array([1, 2, 3])], "notes.txt", { type: "text/plain" })
    const formData = new FormData()
    formData.set("file", file)
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", {
        method: "POST",
        body: formData,
      }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(400)
    expect(globalThis.fetch).not.toHaveBeenCalled()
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

  it("rejects a malformed Gemini response without exposing provider data", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ candidates: [{ content: { parts: [{ text: 42 }] } }] }),
    })
    const response = await onRequest(makeContext())
    expect(response.status).toBe(502)
    const body = await response.json()
    expect(body).toEqual({ error: "OCR service error" })
  })

  it("sends image data to Gemini inline", async () => {
    const fetchMock = vi.fn().mockResolvedValue(geminiSuccess("text"))
    globalThis.fetch = fetchMock
    const ctx = makeContext()
    await onRequest(ctx)
    const geminiUrl = fetchMock.mock.calls[0][0] as string
    const geminiBody = JSON.parse(fetchMock.mock.calls[0][1].body as string)
    expect(geminiUrl).toContain("gemini-3.1-flash-lite:generateContent")
    expect(geminiBody.contents[0].parts[1].inline_data.mime_type).toBe("image/png")
    expect(geminiBody.generationConfig).toBeUndefined()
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
    expect(body).toEqual({ error: "OCR service error" })
    expect(openaiCreateMock).not.toHaveBeenCalled()
  })

  it("returns 502 when Gemini and OpenAI both fail", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
    openaiCreateMock.mockRejectedValue(new Error("openai down"))
    const response = await onRequest(makeContext())
    expect(response.status).toBe(502)
    const body = await response.json()
    expect(body).toEqual({ error: "OCR service error" })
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

  it("caps extracted text at 30000 characters", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiSuccess("x".repeat(35_000)))
    const response = await onRequest(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text.length).toBe(30_000)
  })

  it("processes raw PDF and returns extracted text", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiSuccess("PDF text"))
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        body: new Uint8Array([37, 80, 68, 70]),
      }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("PDF text")
    expect(openaiCreateMock).not.toHaveBeenCalled()
  })

  it("sends PDF to Gemini with the document prompt and token cap", async () => {
    const fetchMock = vi.fn().mockResolvedValue(geminiSuccess("text"))
    globalThis.fetch = fetchMock
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        body: new Uint8Array([37, 80, 68, 70]),
      }),
    })
    await onRequest(ctx)
    const geminiBody = JSON.parse(fetchMock.mock.calls[0][1].body as string)
    expect(geminiBody.contents[0].parts[0].text).toContain("Extract all text from this document")
    expect(geminiBody.contents[0].parts[1].inline_data.mime_type).toBe("application/pdf")
    expect(geminiBody.generationConfig.maxOutputTokens).toBe(8192)
  })

  it("accepts raw PDF with charset parameter in content-type", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiSuccess("PDF text"))
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/pdf; charset=utf-8" },
        body: new Uint8Array([37, 80, 68, 70]),
      }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("PDF text")
  })

  it("returns 413 when raw PDF exceeds max size", async () => {
    globalThis.fetch = vi.fn()
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/pdf", "Content-Length": String(11 * 1024 * 1024) },
      }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(413)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("processes PDF from form-data", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiSuccess("Form PDF text"))
    const file = new File([new Uint8Array([37, 80, 68, 70])], "scan.pdf", { type: "application/pdf" })
    const formData = new FormData()
    formData.set("file", file)
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", {
        method: "POST",
        body: formData,
      }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("Form PDF text")
  })

  it("returns 413 when form-data PDF exceeds max size", async () => {
    globalThis.fetch = vi.fn()
    const file = new File([new Uint8Array(11 * 1024 * 1024)], "scan.pdf", { type: "application/pdf" })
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
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("falls back to OpenAI with a file content part when Gemini fails on a PDF", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
    openaiCreateMock.mockResolvedValue(openaiSuccess("OpenAI PDF text"))
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        body: new Uint8Array([37, 80, 68, 70]),
      }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("OpenAI PDF text")
    expect(openaiCreateMock).toHaveBeenCalledTimes(1)
    const params = openaiCreateMock.mock.calls[0][0]
    expect(params.model).toBe("gpt-5.4-nano")
    expect(params.max_tokens).toBe(8192)
    const filePart = params.messages[1].content[0]
    expect(filePart.type).toBe("file")
    expect(filePart.file.file_data).toMatch(/^data:application\/pdf;base64,/)
    expect(filePart.file.filename).toBe("document.pdf")
    expect(params.messages[1].content[1].text).toBe("Analyze this document.")
    expect(params.messages[0].content).toContain("Extract all text from this document")
  })

  it("returns 502 when Gemini and OpenAI both fail on a PDF", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
    openaiCreateMock.mockRejectedValue(new Error("openai pdf down"))
    const ctx = makeContext({
      request: new Request("https://example.com/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        body: new Uint8Array([37, 80, 68, 70]),
      }),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(502)
    const body = await response.json()
    expect(body).toEqual({ error: "OCR service error" })
    expect(releaseBudgetMock).toHaveBeenCalledWith(expect.any(Object), expect.any(Object), "free", "u1", 9_000)
  })

  describe("token budget", () => {
    it("reserves the image estimate before the OpenAI fallback", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      openaiCreateMock.mockResolvedValue(openaiSuccess("OpenAI text"))
      await onRequest(makeContext())
      expect(reserveBudgetMock).toHaveBeenCalledWith(expect.any(Object), "free", "u1", 400)
    })

    it("reserves the pdf estimate for PDF fallbacks", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      openaiCreateMock.mockResolvedValue(openaiSuccess("OpenAI PDF text"))
      const ctx = makeContext({
        request: new Request("https://example.com/api/ocr", {
          method: "POST",
          headers: { "Content-Type": "application/pdf" },
          body: new Uint8Array([37, 80, 68, 70]),
        }),
      })
      await onRequest(ctx)
      expect(reserveBudgetMock).toHaveBeenCalledWith(expect.any(Object), "free", "u1", 9_000)
    })

    it("settles with actual OpenAI usage on success", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      openaiCreateMock.mockResolvedValue({
        choices: [{ message: { content: "OpenAI text" } }],
        usage: { total_tokens: 123 },
      })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      expect(settleBudgetMock).toHaveBeenCalledWith(expect.any(Object), "free", "u1", 400, 123, { skipTotal: false })
      expect(releaseBudgetMock).not.toHaveBeenCalled()
    })

    it("settles with the estimate when usage is missing", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      openaiCreateMock.mockResolvedValue(openaiSuccess("OpenAI text"))
      await onRequest(makeContext())
      expect(settleBudgetMock).toHaveBeenCalledWith(expect.any(Object), "free", "u1", 400, 400, { skipTotal: false })
    })

    it("releases the reservation when every OpenAI key fails", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      openaiCreateMock.mockRejectedValue(new Error("openai down"))
      const response = await onRequest(makeContext())
      expect(response.status).toBe(502)
      expect(releaseBudgetMock).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ userReserved: true }), "free", "u1", 400)
      expect(settleBudgetMock).not.toHaveBeenCalled()
    })

    it("does not touch the budget when Gemini succeeds", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiSuccess("Gemini text"))
      await onRequest(makeContext())
      expect(reserveBudgetMock).not.toHaveBeenCalled()
      expect(settleBudgetMock).not.toHaveBeenCalled()
      expect(releaseBudgetMock).not.toHaveBeenCalled()
    })

    it("blocks free users at their personal limit with 402 and a retry window", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      reserveBudgetMock.mockResolvedValue({
        totalReserved: true,
        freeReserved: true,
        userReserved: false,
        premiumDailyReserved: false,
        freeWeeklyReserved: false,
        failure: "user",
      })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(402)
      expect(response.headers.get("Retry-After")).toBe("3600")
      const body = await response.json()
      expect(body).toMatchObject({ error: "BUDGET_EXHAUSTED", reason: "user_limit_free" })
      expect(releaseBudgetMock).toHaveBeenCalledWith(expect.any(Object), expect.any(Object), "free", "u1", 400)
      expect(openaiCreateMock).not.toHaveBeenCalled()
    })

    it("blocks free users at their weekly limit with a weekly retry window", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      reserveBudgetMock.mockResolvedValue({
        totalReserved: true,
        freeReserved: true,
        userReserved: true,
        premiumDailyReserved: false,
        freeWeeklyReserved: false,
        failure: "user-weekly",
      })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(402)
      expect(getBudgetRetryAfterMock).toHaveBeenCalledWith("free", true)
      expect((await response.json()).reason).toBe("user_limit_free")
    })

    it("blocks premium users at their personal limit", async () => {
      vi.mocked(getSessionUser).mockResolvedValue({
        user: { id: "u1", email: "t@t.com", name: "T", plan: "premium" },
        session: { id: "sess_1" },
      } as any)
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      reserveBudgetMock.mockResolvedValue({
        totalReserved: true,
        freeReserved: false,
        userReserved: false,
        premiumDailyReserved: false,
        freeWeeklyReserved: false,
        failure: "user",
      })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(402)
      expect((await response.json()).reason).toBe("user_limit_premium")
    })

    it("lets premium users use the paid fallback when only the total pool is exhausted", async () => {
      vi.mocked(getSessionUser).mockResolvedValue({
        user: { id: "u1", email: "t@t.com", name: "T", plan: "premium" },
        session: { id: "sess_1" },
      } as any)
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      reserveBudgetMock.mockResolvedValue({
        totalReserved: false,
        freeReserved: false,
        userReserved: true,
        premiumDailyReserved: true,
        freeWeeklyReserved: false,
        failure: "total",
      })
      openaiCreateMock.mockResolvedValue({
        choices: [{ message: { content: "OpenAI text" } }],
        usage: { total_tokens: 50 },
      })
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      expect(settleBudgetMock).toHaveBeenCalledWith(expect.any(Object), "premium", "u1", 400, 50, { skipTotal: true })
    })

    it("returns 500 when the budget reservation fails", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      reserveBudgetMock.mockRejectedValue(new Error("D1 down"))
      const response = await onRequest(makeContext())
      expect(response.status).toBe(500)
      expect(openaiCreateMock).not.toHaveBeenCalled()
    })

    it("still returns OCR text when budget settlement fails after success", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      openaiCreateMock.mockResolvedValue(openaiSuccess("OpenAI text"))
      settleBudgetMock.mockRejectedValue(new Error("settle down"))
      const response = await onRequest(makeContext())
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.text).toBe("OpenAI text")
    })

    it("releases the reservation even when release itself fails", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      openaiCreateMock.mockRejectedValue(new Error("openai down"))
      releaseBudgetMock.mockRejectedValue(new Error("release down"))
      const response = await onRequest(makeContext())
      expect(response.status).toBe(502)
    })
  })

  describe("blocks mode", () => {
    beforeEach(() => {
      // vi.clearAllMocks keeps implementations; these tests must start with
      // OpenAI "unavailable" so Gemini behavior is the only variable.
      openaiCreateMock.mockReset()
    })

    function blocksRequest() {
      const file = new File([new Uint8Array([1, 2, 3])], "page.png", { type: "image/png" })
      const formData = new FormData()
      formData.set("file", file)
      formData.set("mode", "blocks")
      return new Request("https://example.com/api/ocr", {
        method: "POST",
        body: formData,
      })
    }

    it("returns validated items for a valid blocks response", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiSuccess(JSON.stringify([
        { kind: "heading", level: 1, text: "Title" },
        { kind: "paragraph", text: "Body text" },
        { kind: "table", headers: ["a"], rows: [["1"]] },
      ])))
      const ctx = makeContext({ request: blocksRequest() })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.items).toHaveLength(3)
      expect(body.items[0]).toMatchObject({ kind: "heading", level: 1, text: "Title" })
      expect(openaiCreateMock).not.toHaveBeenCalled()
    })

    it("rejects image and pagebreak kinds", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiSuccess(JSON.stringify([
        { kind: "image", x: 0, y: 0, width: 10, height: 10 },
      ])))
      const ctx = makeContext({ request: blocksRequest() })
      const response = await onRequest(ctx)
      // Gemini produced an image block (which the vision engine cannot
      // crop); OpenAI is unavailable, so both attempts are filtered.
      expect(response.status).toBe(422)
      const body = await response.json()
      expect(body.error).toContain("invalid block data")
    })

    it("rejects invalid item shapes", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiSuccess(JSON.stringify([
        { kind: "table", headers: "not-an-array" },
      ])))
      const ctx = makeContext({ request: blocksRequest() })
      const response = await onRequest(ctx)
      expect(response.status).toBe(422)
      const body = await response.json()
      expect(body.error).toContain("invalid block data")
    })

    it("retries with feedback when the first response is invalid JSON", async () => {
      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce(geminiSuccess("Here is the output: [not json"))
        .mockResolvedValueOnce(geminiSuccess(JSON.stringify([{ kind: "paragraph", text: "ok" }])))
      const ctx = makeContext({ request: blocksRequest() })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
      expect(globalThis.fetch).toHaveBeenCalledTimes(2)
      const secondPrompt = JSON.parse((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[1][1].body as string)
        .contents[0].parts[0].text as string
      expect(secondPrompt).toContain("was rejected")
    })

    it("falls back to OpenAI and settles the budget on success", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      openaiCreateMock.mockResolvedValue(openaiSuccess(JSON.stringify([
        { kind: "paragraph", text: "from openai" },
      ])))
      const ctx = makeContext({ request: blocksRequest() })
      const response = await onRequest(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.items[0]).toMatchObject({ kind: "paragraph", text: "from openai" })
      expect(openaiCreateMock).toHaveBeenCalledTimes(1)
      expect(settleBudgetMock).toHaveBeenCalled()
    })

    it("releases the budget when OpenAI output is invalid", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(geminiFailure(503, "overloaded"))
      openaiCreateMock.mockResolvedValue(openaiSuccess("not json at all"))
      const ctx = makeContext({ request: blocksRequest() })
      const response = await onRequest(ctx)
      expect(response.status).toBe(422)
      expect(releaseBudgetMock).toHaveBeenCalledWith(expect.any(Object), expect.any(Object), "free", "u1", 12_000)
    })
  })
})
