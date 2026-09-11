// @vitest-environment node
import { describe, expect, it } from "vitest"
import { getCorsHeaders } from "./response"
import { json, methodNotAllowed, problem, rateLimited, unauthorized } from "./response"

describe("API response helpers", () => {
  it("produces a JSON response with the default CORS policy", async () => {
    const response = json({ ok: true })
    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toBe("application/json")
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*")
    expect(await response.json()).toEqual({ ok: true })
  })

  it("keeps problem responses stable and machine-readable", async () => {
    const response = problem("Bad input", 400, "INVALID_REQUEST", { "X-Test": "1" }, [{ path: ["id"] }])
    expect(response.status).toBe(400)
    expect(response.headers.get("X-Test")).toBe("1")
    expect(await response.json()).toEqual({
      error: "Bad input",
      code: "INVALID_REQUEST",
      details: [{ path: ["id"] }],
    })
  })

  it("provides common authentication, rate-limit, and method errors", async () => {
    expect(await unauthorized().json()).toEqual({ error: "Authentication required", code: "ACCOUNT_REQUIRED" })
    const limited = rateLimited(12)
    expect(limited.status).toBe(429)
    expect(limited.headers.get("Retry-After")).toBe("12")
    expect(await limited.json()).toEqual({ error: "Rate limit exceeded", code: "RATE_LIMITED", retryAfter: 12 })
    const method = methodNotAllowed("GET, POST")
    expect(method.status).toBe(405)
    expect(method.headers.get("Allow")).toBe("GET, POST")
  })

  it("reflects only explicitly allowed credentialed origins", () => {
    expect(getCorsHeaders("https://app.underleaf.xyz")).toMatchObject({
      "Access-Control-Allow-Origin": "https://app.underleaf.xyz",
      "Access-Control-Allow-Credentials": "true",
      Vary: "Origin",
    })
    expect(getCorsHeaders("https://attacker.example")["Access-Control-Allow-Origin"]).toBe("*")
  })
})
