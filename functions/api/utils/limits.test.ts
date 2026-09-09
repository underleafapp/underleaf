// @vitest-environment node
import { describe, it, expect } from "vitest"
import { readJsonBody, serializedSize, sanitizeInt, truncate } from "./limits"

describe("readJsonBody", () => {
  it("parses a valid JSON body", async () => {
    const req = new Request("https://example.com", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ok: true }),
    })
    const result = await readJsonBody<{ ok: boolean }>(req, 1024)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.body).toEqual({ ok: true })
  })

  it("rejects a body that exceeds maxBytes", async () => {
    const req = new Request("https://example.com", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: "x".repeat(5000) }),
    })
    const result = await readJsonBody(req, 1024)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(413)
  })

  it("rejects a body based on Content-Length without reading it", async () => {
    const headers = new Headers({ "Content-Type": "application/json" })
    headers.set("Content-Length", "1000000")
    const req = new Request("https://example.com", { method: "POST", headers })
    const result = await readJsonBody(req, 1024)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(413)
  })

  it("returns 400 for invalid JSON", async () => {
    const req = new Request("https://example.com", { method: "POST", body: "not json" })
    const result = await readJsonBody(req, 1024)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(400)
  })

  it("preserves caller CORS headers on parsing errors", async () => {
    const req = new Request("https://example.com", { method: "POST", body: "not json" })
    const result = await readJsonBody(req, 1024, {
      "Access-Control-Allow-Origin": "null",
      "Access-Control-Allow-Credentials": "true",
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.headers.get("Access-Control-Allow-Origin")).toBe("null")
      expect(result.response.headers.get("Access-Control-Allow-Credentials")).toBe("true")
    }
  })
})

describe("serializedSize", () => {
  it("returns the byte length of a serializable value", () => {
    expect(serializedSize({ a: 1 })).toBe(JSON.stringify({ a: 1 }).length)
    expect(serializedSize("hello")).toBe(7)
  })

  it("saturates for un-serializable input", () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(serializedSize(circular)).toBe(Number.MAX_SAFE_INTEGER)
  })
})

describe("sanitizeInt", () => {
  it("returns the fallback for missing or empty input", () => {
    expect(sanitizeInt(null, 20, 50)).toBe(20)
    expect(sanitizeInt("", 20, 50)).toBe(20)
  })

  it("clamps non-numeric input to the fallback", () => {
    expect(sanitizeInt("abc", 20, 50)).toBe(20)
    expect(sanitizeInt("NaN", 20, 50)).toBe(20)
  })

  it("clamps negatives to the fallback", () => {
    expect(sanitizeInt("-5", 20, 50)).toBe(20)
  })

  it("clamps to the max", () => {
    expect(sanitizeInt("1000", 20, 50)).toBe(50)
  })

  it("returns the parsed value within range", () => {
    expect(sanitizeInt("25", 20, 50)).toBe(25)
  })
})

describe("truncate", () => {
  it("truncates strings over the limit", () => {
    expect(truncate("abcdef", 3)).toBe("abc")
  })

  it("returns short strings unchanged", () => {
    expect(truncate("ab", 10)).toBe("ab")
  })

  it("returns an empty string for non-strings", () => {
    expect(truncate(123 as unknown as string, 10)).toBe("")
    expect(truncate(undefined as unknown as string, 10)).toBe("")
  })
})
