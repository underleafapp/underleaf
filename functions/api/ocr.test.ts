// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequest } from "./ocr"

vi.mock("./utils/auth", () => ({
  getSessionUser: vi.fn(),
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

import { getSessionUser } from "./utils/auth"

function makeContext(overrides: Record<string, unknown> = {}) {
  const defaultEnv: Record<string, unknown> = {
    GEMINI_API_KEY: "test-key",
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
    const ctx = makeContext({ env: { GEMINI_API_KEY: undefined, GEMINI_API_KEYS: undefined, DB: { prepare: vi.fn() } as unknown as D1Database } })
    const response = await onRequest(ctx)
    expect(response.status).toBe(500)
  })

  it("processes raw image and returns extracted text", async () => {
    const fakeResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({
        candidates: [{ content: { parts: [{ text: "Extracted text" }] } }],
      }),
    }
    globalThis.fetch = vi.fn().mockResolvedValue(fakeResponse)
    const ctx = makeContext()
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.text).toBe("Extracted text")
  })

  it("returns 502 when all API keys fail", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, text: vi.fn().mockResolvedValue("API error") })
    const ctx = makeContext()
    const response = await onRequest(ctx)
    expect(response.status).toBe(502)
  })
})
