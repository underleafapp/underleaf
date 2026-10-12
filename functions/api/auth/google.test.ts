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
    request: (overrides.request as Request | undefined) ?? new Request("https://example.com/api/auth/google"),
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
    const stored = JSON.parse(value)
    expect(stored.browserBinding).toMatch(/^[0-9a-f-]{36}$/)
    expect(options).toEqual({ expirationTtl: 600 })
    expect(res.headers.get("Set-Cookie")).toContain(`__oauth_state=${stored.browserBinding}`)
  })

  it("returns 500 when the KV state store fails", async () => {
    const kvPut = vi.fn().mockRejectedValue(new Error("KV down"))
    const res = await onRequestGet(makeContext({ env: { AGENT_SESSIONS: { put: kvPut } as any } }))
    expect(res.status).toBe(500)
  })

  it("stores a validated desktop PKCE handoff with the browser binding", async () => {
    const kvPut = vi.fn().mockResolvedValue(undefined)
    const challenge = "a".repeat(43)
    const desktopState = "b".repeat(43)
    const res = await onRequestGet(makeContext({
      request: new Request(`https://example.com/api/auth/google?desktop_challenge=${challenge}&desktop_state=${desktopState}`),
      env: { AGENT_SESSIONS: { put: kvPut } as any },
    }))
    expect(res.status).toBe(302)
    expect(JSON.parse(kvPut.mock.calls[0][1])).toMatchObject({ desktopChallenge: challenge, desktopState })
  })

  it("stores a validated device approval return destination in OAuth state", async () => {
    const kvPut = vi.fn().mockResolvedValue(undefined)
    const returnTo = encodeURIComponent("/auth/device?code=ABCD-EFGH")
    const res = await onRequestGet(makeContext({
      request: new Request(`https://example.com/api/auth/google?returnTo=${returnTo}`),
      env: { AGENT_SESSIONS: { put: kvPut } as any },
    }))
    expect(res.status).toBe(302)
    expect(JSON.parse(kvPut.mock.calls[0][1])).toMatchObject({ returnTo: "/auth/device?code=ABCD-EFGH" })
  })

  it.each([
    "https://evil.example/auth/device?code=ABCD-EFGH",
    "//evil.example/auth/device?code=ABCD-EFGH",
    "/\\evil.example/auth/device?code=ABCD-EFGH",
    "/auth/device?code=ABCD-EFGH&next=https://evil.example",
  ])("rejects unsafe OAuth returnTo destinations (%s)", async (returnTo) => {
    const kvPut = vi.fn().mockResolvedValue(undefined)
    const res = await onRequestGet(makeContext({
      request: new Request(`https://example.com/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`),
      env: { AGENT_SESSIONS: { put: kvPut } as any },
    }))
    expect(res.status).toBe(400)
    expect(kvPut).not.toHaveBeenCalled()
  })

  it("rejects incomplete or malformed desktop handoff parameters", async () => {
    const kvPut = vi.fn()
    const res = await onRequestGet(makeContext({
      request: new Request("https://example.com/api/auth/google?desktop_challenge=bad"),
      env: { AGENT_SESSIONS: { put: kvPut } as any },
    }))
    expect(res.status).toBe(400)
    expect(kvPut).not.toHaveBeenCalled()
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
