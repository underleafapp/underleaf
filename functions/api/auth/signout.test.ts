// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost, onRequestOptions } from "./signout"

vi.mock("../utils/auth", () => ({
  deleteSession: vi.fn(),
  parseCookies: vi.fn(() => ({})),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

vi.mock("../utils/cors", () => ({
  getCorsHeaders: vi.fn((origin?: string | null) => origin === "https://underleaf.xyz"
    ? { "Access-Control-Allow-Origin": "https://underleaf.xyz", "Access-Control-Allow-Credentials": "true" }
    : { "Access-Control-Allow-Origin": "*" }),
  json: vi.fn((data: unknown, status = 200, headers?: Record<string, string>) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    })
  }),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

function makeContext(origin?: string) {
  return {
    request: new Request("https://example.com/api/auth/signout", { method: "POST", headers: origin ? { Origin: origin } : undefined }),
    env: {
      DB: { prepare: vi.fn() } as unknown as D1Database,
      AGENT_SESSIONS: {} as KVNamespace,
    },
    data: {},
    params: {},
    waitUntil: vi.fn(),
  } as any
}

describe("signout onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const res = await onRequestPost(makeContext())
    expect(res.status).toBe(429)
  })

  it("deletes the session when a session cookie is present and clears the cookie", async () => {
    vi.mocked(auth.parseCookies).mockReturnValue({ __session: "sess_1" })
    const res = await onRequestPost(makeContext())
    expect(res.status).toBe(200)
    expect(auth.deleteSession).toHaveBeenCalledWith(expect.anything(), "sess_1")
    const setCookie = res.headers.get("Set-Cookie") ?? ""
    expect(setCookie).toContain("__session=")
    expect(setCookie).toContain("Max-Age=0")
  })

  it("uses the same credentialed CORS policy for signout and its preflight", async () => {
    const res = await onRequestPost(makeContext("https://underleaf.xyz"))
    const preflight = await onRequestOptions(makeContext("https://underleaf.xyz"))
    expect(res.headers.get("Access-Control-Allow-Credentials")).toBe("true")
    expect(preflight.headers.get("Access-Control-Allow-Credentials")).toBe("true")
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("https://underleaf.xyz")
  })

  it("does not delete a session when no session cookie is present", async () => {
    vi.mocked(auth.parseCookies).mockReturnValue({})
    const res = await onRequestPost(makeContext())
    expect(res.status).toBe(200)
    expect(auth.deleteSession).not.toHaveBeenCalled()
  })

  it("still clears the cookie and returns 200 when deleting the session fails", async () => {
    vi.mocked(auth.parseCookies).mockReturnValue({ __session: "sess_1" })
    vi.mocked(auth.deleteSession).mockRejectedValue(new Error("DB down"))
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    const res = await onRequestPost(makeContext())

    expect(res.status).toBe(200)
    const setCookie = res.headers.get("Set-Cookie") ?? ""
    expect(setCookie).toContain("__session=")
    expect(setCookie).toContain("Max-Age=0")
    expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
  })
})

describe("onRequestOptions", () => {
  it("returns a CORS response", async () => {
    const res = await onRequestOptions(makeContext())
    expect(res.status).toBe(200)
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })
})
