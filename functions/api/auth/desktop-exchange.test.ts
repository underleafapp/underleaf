// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestPost } from "./desktop-exchange"

vi.mock("../utils/auth", () => ({ createSession: vi.fn() }))
vi.mock("../utils/rate-limit", () => ({ isRateLimited: vi.fn() }))

import { createSession } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"

const code = "c".repeat(43)
const verifier = "v".repeat(43)

function context(firstResult: { user_id: string } | null, origin = "app://underleaf") {
  const bind = vi.fn(() => ({ first: vi.fn().mockResolvedValue(firstResult), run: vi.fn().mockResolvedValue({ meta: { changes: 0 } }) }))
  return {
    request: new Request("https://api.underleaf.xyz/api/auth/desktop-exchange", {
      method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ code, verifier }),
    }),
    env: { DB: { prepare: vi.fn(() => ({ bind })) } as unknown as D1Database },
    data: {}, params: {}, waitUntil: vi.fn(), _bind: bind,
  } as any
}

describe("desktop OAuth exchange", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(createSession).mockResolvedValue({ sessionId: "never-exposed", cookie: "__session=sess; Path=/; HttpOnly; SameSite=Lax; Max-Age=1" })
  })

  it("atomically claims a valid code and returns only a cross-site cookie", async () => {
    const ctx = context({ user_id: "u1" })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(createSession).toHaveBeenCalledWith(ctx.env.DB, "u1")
    expect(response.headers.get("Set-Cookie")).toContain("HttpOnly")
    expect(response.headers.get("Set-Cookie")).toContain("Secure")
    expect(response.headers.get("Set-Cookie")).toContain("SameSite=None")
    expect(response.headers.get("Set-Cookie")).not.toContain("never-exposed")
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true")
    expect(response.headers.get("Vary")).toBe("Origin")
  })

  it("does not grant credentialed CORS to an arbitrary origin", async () => {
    const response = await onRequestPost(context(null, "https://attacker.example"))
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*")
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBeNull()
    expect(response.headers.get("Vary")).toBeNull()
  })

  it("rejects malformed values before querying the authorization-code table", async () => {
    const ctx = context({ user_id: "u1" })
    ctx.request = new Request("https://api.underleaf.xyz/api/auth/desktop-exchange", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: "bad", verifier }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
    expect(ctx.env.DB.prepare).not.toHaveBeenCalled()
  })

  it("rejects wrong-verifier, expired, and replayed claims without creating a session", async () => {
    const ctx = context(null)
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(401)
    expect(createSession).not.toHaveBeenCalled()
  })
})
