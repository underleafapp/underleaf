// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet } from "./google"

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as rateLimit from "../utils/rate-limit"

function makeContext(overrides: Record<string, unknown> = {}) {
  const defaultEnv = {
    DB: { prepare: vi.fn() } as unknown as D1Database,
    AGENT_SESSIONS: {} as KVNamespace,
    GOOGLE_CLIENT_ID: "google-client-id",
    GOOGLE_REDIRECT_URI: "https://example.com/api/auth/callback",
  }
  return {
    request: new Request("https://example.com/api/auth/google"),
    env: overrides.env ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) } : defaultEnv,
    data: {},
    params: {},
    waitUntil: vi.fn(),
  } as any
}

describe("auth/google onRequestGet", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const res = await onRequestGet(makeContext())
    expect(res.status).toBe(429)
  })

  it("redirects to Google with the expected OAuth parameters", async () => {
    const kvPut = vi.fn().mockResolvedValue(undefined)
    const res = await onRequestGet(makeContext({ env: { AGENT_SESSIONS: { put: kvPut } as any } }))

    expect(res.status).toBe(302)
    const location = new URL(res.headers.get("Location") ?? "")
    expect(location.origin).toBe("https://accounts.google.com")
    expect(location.pathname).toBe("/o/oauth2/v2/auth")
    expect(location.searchParams.get("client_id")).toBe("google-client-id")
    expect(location.searchParams.get("redirect_uri")).toBe("https://example.com/api/auth/callback")
    expect(location.searchParams.get("response_type")).toBe("code")
    expect(location.searchParams.get("scope")).toBe("openid email profile")
    expect(location.searchParams.get("access_type")).toBe("offline")
    expect(location.searchParams.get("prompt")).toBe("consent")
    expect(location.searchParams.get("state")).toBeTruthy()
  })

  it("stores the OAuth state in KV with a 10-minute TTL", async () => {
    const kvPut = vi.fn().mockResolvedValue(undefined)
    const res = await onRequestGet(makeContext({ env: { AGENT_SESSIONS: { put: kvPut } as any } }))

    expect(kvPut).toHaveBeenCalledTimes(1)
    const [key, value, options] = kvPut.mock.calls[0]
    expect(key).toMatch(/^auth_state:[0-9a-f-]{36}$/)
    expect(value).toMatch(/^[0-9a-f-]{36}$/)
    expect(options).toEqual({ expirationTtl: 600 })
    expect(res.headers.get("Set-Cookie")).toContain(`__oauth_state=${value}`)
  })

  it("returns 500 when the KV state store fails", async () => {
    const kvPut = vi.fn().mockRejectedValue(new Error("KV down"))
    const res = await onRequestGet(makeContext({ env: { AGENT_SESSIONS: { put: kvPut } as any } }))
    expect(res.status).toBe(500)
  })

  it("returns 500 without redirecting when GOOGLE_CLIENT_ID is missing", async () => {
    const kvPut = vi.fn().mockResolvedValue(undefined)
    const res = await onRequestGet(makeContext({
      env: { AGENT_SESSIONS: { put: kvPut } as any, GOOGLE_CLIENT_ID: "" },
    }))

    expect(res.status).toBe(500)
    expect(kvPut).not.toHaveBeenCalled()
    expect(res.headers.get("Location")).toBeNull()
  })

  it("returns 500 without redirecting when GOOGLE_REDIRECT_URI is missing", async () => {
    const kvPut = vi.fn().mockResolvedValue(undefined)
    const res = await onRequestGet(makeContext({
      env: { AGENT_SESSIONS: { put: kvPut } as any, GOOGLE_REDIRECT_URI: undefined as unknown as string },
    }))

    expect(res.status).toBe(500)
    expect(kvPut).not.toHaveBeenCalled()
    expect(res.headers.get("Location")).toBeNull()
  })
})
