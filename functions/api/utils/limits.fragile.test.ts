// @vitest-environment node
import { describe, expect, it } from "vitest"
import { readJsonBody, sanitizeInt, serializedSize, truncate } from "./limits"

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

describe("readJsonBody fragile boundaries", () => {
  it("accepts a UTF-8 body whose encoded size is exactly the cap", async () => {
    const text = JSON.stringify({ value: "é🙂" })
    const request = new Request("https://example.com", { method: "POST", body: text })

    const result = await readJsonBody<{ value: string }>(request, byteLength(text))

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.body.value).toBe("é🙂")
  })

  it("rejects multibyte UTF-8 that is under the character cap but over the byte cap", async () => {
    const text = JSON.stringify({ value: "🙂".repeat(20) })
    expect(text.length).toBeLessThan(byteLength(text))
    const capBetweenCharactersAndBytes = text.length + 1
    const request = new Request("https://example.com", { method: "POST", body: text })

    const result = await readJsonBody(request, capBetweenCharactersAndBytes)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(413)
      expect(await result.response.json()).toEqual({ error: "Request body too large" })
    }
  })

  it("does not trust an understated Content-Length header", async () => {
    const text = JSON.stringify({ value: "x".repeat(200) })
    const request = new Request("https://example.com", {
      method: "POST",
      headers: { "Content-Length": "1" },
      body: text,
    })

    const result = await readJsonBody(request, 32)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(413)
  })

  it("ignores malformed Content-Length and validates the actual body", async () => {
    const text = JSON.stringify({ ok: true })
    const request = new Request("https://example.com", {
      method: "POST",
      headers: { "Content-Length": "garbage" },
      body: text,
    })

    const result = await readJsonBody<{ ok: boolean }>(request, 1024)

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.body).toEqual({ ok: true })
  })

  it("returns 400 when reading the body itself fails", async () => {
    const request = {
      headers: new Headers(),
      text: async () => { throw new Error("stream aborted") },
    } as unknown as Request

    const result = await readJsonBody(request, 1024)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(400)
      expect(await result.response.json()).toEqual({ error: "Invalid request body" })
    }
  })
})

describe("limit helpers fragile boundaries", () => {
  it("serializedSize counts UTF-8 bytes rather than UTF-16 code units", () => {
    const value = { text: "é🙂" }
    const json = JSON.stringify(value)
    expect(serializedSize(value)).toBe(byteLength(json))
    expect(serializedSize(value)).toBeGreaterThan(json.length)
  })

  it("sanitizeInt preserves zero, caps huge values, and rejects negative text", () => {
    expect(sanitizeInt("0", 10, 50)).toBe(0)
    expect(sanitizeInt("999999999999999999999", 10, 50)).toBe(10)
    expect(sanitizeInt("-0.1", 10, 50)).toBe(10)
  })

  it("sanitizeInt rejects partially numeric, fractional, and unsafe integer text", () => {
    expect(sanitizeInt("12junk", 7, 50)).toBe(7)
    expect(sanitizeInt("3.9", 7, 50)).toBe(7)
    expect(sanitizeInt("1e2", 7, 50)).toBe(7)
    expect(sanitizeInt(String(Number.MAX_SAFE_INTEGER + 1), 7, 50)).toBe(7)
    expect(sanitizeInt(" 12 ", 7, 50)).toBe(12)
  })

  it("sanitizeInt still clamps valid integers above the configured maximum", () => {
    expect(sanitizeInt("999", 10, 50)).toBe(50)
  })

  it("truncate handles an exact boundary and zero-length cap", () => {
    expect(truncate("abcd", 4)).toBe("abcd")
    expect(truncate("abcd", 0)).toBe("")
  })
})
