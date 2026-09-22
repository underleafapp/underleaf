// @vitest-environment node
import { describe, expect, it } from "vitest"
import { z } from "zod"
import { decodePathSegment, parseJsonBody } from "./request"

const bodySchema = z.object({ message: z.string().min(1) })

describe("parseJsonBody", () => {
  it("returns validated data for a valid body", async () => {
    const result = await parseJsonBody(
      new Request("https://example.test/api", {
        method: "POST",
        body: JSON.stringify({ message: "hello" }),
      }),
      bodySchema,
      1024,
    )

    expect(result).toEqual({ ok: true, data: { message: "hello" } })
  })

  it("rejects malformed JSON with a stable 400 problem", async () => {
    const result = await parseJsonBody(
      new Request("https://example.test/api", { method: "POST", body: "{" }),
      bodySchema,
      1024,
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe("invalid_json")
      expect(result.response.status).toBe(400)
      expect(await result.response.json()).toEqual({ error: "Invalid JSON body", code: "INVALID_JSON" })
    }
  })

  it("rejects schema-invalid JSON with validation details", async () => {
    const result = await parseJsonBody(
      new Request("https://example.test/api", { method: "POST", body: JSON.stringify({ message: 42 }) }),
      bodySchema,
      1024,
      { "Access-Control-Allow-Origin": "https://app.underleaf.xyz" },
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe("invalid_schema")
      expect(result.response.status).toBe(400)
      expect(result.response.headers.get("Access-Control-Allow-Origin")).toBe("https://app.underleaf.xyz")
      const body = await result.response.json() as { code: string; details: unknown[] }
      expect(body.code).toBe("INVALID_REQUEST")
      expect(body.details.length).toBeGreaterThan(0)
    }
  })

  it("enforces Content-Length before reading an oversized body", async () => {
    const result = await parseJsonBody(
      new Request("https://example.test/api", {
        method: "POST",
        headers: { "Content-Length": "2048" },
        body: JSON.stringify({ message: "small" }),
      }),
      bodySchema,
      1024,
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe("too_large")
      expect(result.response.status).toBe(413)
    }
  })

  it("enforces UTF-8 byte limits for chunked bodies", async () => {
    const result = await parseJsonBody(
      new Request("https://example.test/api", { method: "POST", body: JSON.stringify({ message: "😀😀" }) }),
      bodySchema,
      10,
    )

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("too_large")
  })
})

describe("decodePathSegment", () => {
  it("returns null for malformed percent escapes instead of throwing", () => {
    expect(decodePathSegment("draft%ZZ")).toBeNull()
    expect(decodePathSegment("draft%2Fv2")).toBe("draft/v2")
  })
})
