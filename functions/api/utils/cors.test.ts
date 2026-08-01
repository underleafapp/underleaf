// @vitest-environment node
import { describe, it, expect } from "vitest"
import { corsHeaders, getCorsHeaders, json } from "./cors"

describe("cors", () => {
  it("exports static corsHeaders", () => {
    expect(corsHeaders["Access-Control-Allow-Origin"]).toBe("*")
    expect(corsHeaders["Access-Control-Allow-Methods"]).toContain("GET")
  })

  it("getCorsHeaders defaults to wildcard when no origin", () => {
    expect(getCorsHeaders()).toMatchObject({ "Access-Control-Allow-Origin": "*" })
    expect(getCorsHeaders(null)).toMatchObject({ "Access-Control-Allow-Origin": "*" })
  })

  it("getCorsHeaders echoes the supplied origin", () => {
    expect(getCorsHeaders("https://x.com")["Access-Control-Allow-Origin"]).toBe("https://x.com")
  })

  it("json builds a JSON response with given status", async () => {
    const res = json({ ok: true }, 201)
    expect(res.status).toBe(201)
    expect(res.headers.get("Content-Type")).toContain("application/json")
    expect(await res.json()).toEqual({ ok: true })
  })

  it("json merges extra headers and keeps CORS defaults", () => {
    const res = json({}, 200, { "X-Custom": "1" })
    expect(res.headers.get("X-Custom")).toBe("1")
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })
})
