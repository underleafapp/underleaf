// @vitest-environment node
import { describe, expect, it, vi } from "vitest"
import { HTTPException } from "hono/http-exception"
import { AgentDomainError } from "../../../src/contracts/errors"
import { createApiTestApp } from "../testing"
import { Logger } from "../utils/logger"

const domainPath = "/api/__test-domain-error"
const httpPath = "/api/__test-http-error"
const httpHeadersPath = "/api/__test-http-headers-error"
const unknownPath = "/api/__test-unknown-error"
const reusedErrorPath = "/api/__test-reused-error"
const endpointCorsPath = "/api/__test-endpoint-cors"
const reusedError = new Error("reused internal detail")

const api = createApiTestApp()
const { app } = api
app.get(domainPath, () => {
  throw new AgentDomainError("MODEL_RATE_LIMITED", "The model is busy")
})
app.get(httpPath, () => {
  throw new HTTPException(400, { message: "Invalid request" })
})
app.get(httpHeadersPath, () => {
  throw new HTTPException(429, {
    message: "Too many requests",
    res: new Response("legacy body", {
      status: 429,
      headers: {
        Allow: "POST",
        "Retry-After": "17",
        "WWW-Authenticate": 'Bearer realm="underleaf"',
        "X-Provider": "quota",
      },
    }),
  })
})
app.get(unknownPath, () => {
  throw new Error("secret internal detail")
})
app.get(reusedErrorPath, () => {
  throw reusedError
})
app.get(endpointCorsPath, () => {
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "https://custom.example",
    },
  })
})

describe("root API error mapping", () => {
  it("maps domain errors to stable problems with trace and CORS headers", async () => {
    const response = await api.request(`https://example.com${domainPath}`, {
      headers: { Origin: "https://app.underleaf.xyz" },
    })

    expect(response.status).toBe(429)
    expect(response.headers.get("x-trace-id")).toMatch(/^[0-9a-f]{32}$/)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://app.underleaf.xyz")
    expect(await response.json()).toEqual({ error: "The model is busy", code: "MODEL_RATE_LIMITED" })
  })

  it("normalizes Hono HTTP exceptions instead of leaking text responses", async () => {
    const response = await api.request(`https://example.com${httpPath}`)

    expect(response.status).toBe(400)
    expect(response.headers.get("x-trace-id")).toMatch(/^[0-9a-f]{32}$/)
    expect(await response.json()).toEqual({ error: "Invalid request", code: "HTTP_ERROR" })
  })

  it("preserves HTTP exception headers while normalizing the response body", async () => {
    const response = await api.request(`https://example.com${httpHeadersPath}`)

    expect(response.status).toBe(429)
    expect(response.headers.get("Allow")).toBe("POST")
    expect(response.headers.get("Retry-After")).toBe("17")
    expect(response.headers.get("WWW-Authenticate")).toBe('Bearer realm="underleaf"')
    expect(response.headers.get("X-Provider")).toBe("quota")
    expect(response.headers.get("Content-Type")).toMatch(/^application\/json/)
    expect(await response.json()).toEqual({ error: "Too many requests", code: "HTTP_ERROR" })
  })

  it("leaves endpoint CORS overrides intact", async () => {
    const response = await api.request(`https://example.com${endpointCorsPath}`, {
      headers: { Origin: "https://app.underleaf.xyz" },
    })

    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://custom.example")
  })

  it("does not root-log expected failures and logs each unknown invocation", async () => {
    const warn = vi.spyOn(Logger.prototype, "warn")
    const error = vi.spyOn(Logger.prototype, "error")

    const expected = await api.request(`https://example.com${domainPath}`)
    const expectedHttp = await api.request(`https://example.com${httpPath}`)
    const unknown = await api.request(`https://example.com${unknownPath}`)
    const reused1 = await api.request(`https://example.com${reusedErrorPath}`)
    const reused2 = await api.request(`https://example.com${reusedErrorPath}`)

    expect(expected.status).toBe(429)
    expect(expectedHttp.status).toBe(400)
    expect(unknown.status).toBe(500)
    expect(reused1.status).toBe(500)
    expect(reused2.status).toBe(500)
    expect(await unknown.json()).toEqual({ error: "Internal server error", code: "INTERNAL_ERROR" })
    expect(warn).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledTimes(3)

    warn.mockRestore()
    error.mockRestore()
  })

  it("keeps not-found responses in the same traceable CORS envelope", async () => {
    const response = await api.request("https://example.com/api/__missing-error-contract", {
      headers: { Origin: "https://app.underleaf.xyz" },
    })

    expect(response.status).toBe(404)
    expect(response.headers.get("x-trace-id")).toMatch(/^[0-9a-f]{32}$/)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://app.underleaf.xyz")
    expect(await response.json()).toEqual({ error: "Not Found", code: "NOT_FOUND" })
  })
})
