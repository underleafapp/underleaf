import { describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { CloudHttp, type FetchPort } from "./http"

const responseSchema = z.object({ success: z.literal(true) })
const origin = "https://api.underleaf.xyz"

describe("bounded authenticated cloud HTTP transport", () => {
  it("keeps the response deadline active after headers arrive", async () => {
    const fetchPort = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({ pull: () => new Promise(() => undefined) }), { status: 200 }))
    const http = new CloudHttp(origin, fetchPort as unknown as FetchPort, 20)

    await expect(http.request("/api/drafts/doc", responseSchema)).rejects.toMatchObject({ code: "TIMEOUT" })
  })

  it("maps non-JSON authentication failures from the HTTP status", async () => {
    const fetchPort = vi.fn(async () => new Response("proxy login required", { status: 401, headers: { "content-type": "text/html" } }))
    const http = new CloudHttp(origin, fetchPort as unknown as FetchPort)

    await expect(http.request("/api/drafts/doc", responseSchema)).rejects.toMatchObject({
      code: "AUTH_REQUIRED",
      status: 401,
      message: "Sign in to connect this computer to Underleaf.",
    })
  })

  it("names the status when an older server rejects an agent route with an empty 405", async () => {
    const fetchPort = vi.fn(async () => new Response(null, { status: 405, headers: { "x-trace-id": "trace-405" } }))
    const http = new CloudHttp(origin, fetchPort as unknown as FetchPort)

    await expect(http.request("/api/auth/device-authorizations", responseSchema, { method: "POST", body: {} })).rejects.toMatchObject({
      status: 405,
      message: expect.stringContaining("older version"),
      details: { traceId: "trace-405" },
    })
  })

  it("returns an unknown-commit error when a successful write has an invalid receipt", async () => {
    const fetchPort = vi.fn(async () => new Response("{not-json", { status: 200 }))
    const http = new CloudHttp(origin, fetchPort as unknown as FetchPort)

    await expect(http.request("/api/agent/documents/doc/operations", responseSchema, {
      method: "POST",
      body: { operationId: "operation-uncertain" },
    })).rejects.toMatchObject({ code: "COMMIT_UNKNOWN", details: { operationId: "operation-uncertain" } })
  })

  it("keeps an oversized successful mutation receipt in the unknown-commit path", async () => {
    const fetchPort = vi.fn(async () => new Response("{}", {
      status: 200,
      headers: { "content-length": String(50 * 1024 * 1024 + 1) },
    }))
    const http = new CloudHttp(origin, fetchPort as unknown as FetchPort)

    await expect(http.request("/api/agent/documents/doc/operations", responseSchema, {
      method: "POST",
      body: { operationId: "operation-oversized-receipt" },
    })).rejects.toMatchObject({ code: "COMMIT_UNKNOWN", details: { operationId: "operation-oversized-receipt" } })
  })

  it("keeps transport failures for reads distinguishable from authorization failures", async () => {
    const fetchPort = vi.fn(async () => { throw new TypeError("offline") })
    const http = new CloudHttp(origin, fetchPort as unknown as FetchPort)

    await expect(http.request("/api/drafts/doc", responseSchema)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE", retryable: true })
  })

  it("rejects routes that leave the configured API origin", async () => {
    const fetchPort = vi.fn()
    const http = new CloudHttp(origin, fetchPort as unknown as FetchPort)

    await expect(http.request("https://attacker.example/api/drafts/doc", responseSchema)).rejects.toMatchObject({ code: "INVALID_INPUT" })
    expect(fetchPort).not.toHaveBeenCalled()
  })
})
