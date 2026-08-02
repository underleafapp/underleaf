// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequest } from "./fix-with-ai"

vi.mock("./utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("./utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

vi.mock("./utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
}))

import { getSessionUser } from "./utils/auth"
import * as rateLimit from "./utils/rate-limit"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

describe("fix-with-ai auth enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null)
    const ctx = {
      request: new Request("https://example.com/api/fix-with-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "test error" }),
      }),
      env: { DB: { prepare: vi.fn() } as unknown as D1Database },
      data: { logger: mockLogger() },
      params: {},
    } as any
    const response = await onRequest(ctx)
    expect(response.status).toBe(401)
  })

  it("allows authenticated requests through and rate-limits by user id", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "User" },
    } as any)
    const ctx = {
      request: new Request("https://example.com/api/fix-with-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      env: { DB: { prepare: vi.fn() } as unknown as D1Database },
      data: { logger: mockLogger() },
      params: {},
    } as any
    const response = await onRequest(ctx)
    expect(rateLimit.isRateLimited).toHaveBeenCalledWith(expect.any(Object), "u1", 20, 60, "fix-with-ai")
    expect(response.status).toBe(400)
  })
})
