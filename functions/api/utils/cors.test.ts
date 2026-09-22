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

  it("getCorsHeaders also treats an empty origin as absent", () => {
    expect(getCorsHeaders("")["Access-Control-Allow-Origin"]).toBe("*")
  })

  it("enables credentialed CORS only for the desktop and first-party origins", () => {
    expect(getCorsHeaders("null")).toMatchObject({
      "Access-Control-Allow-Origin": "null",
      "Access-Control-Allow-Credentials": "true",
      Vary: "Origin",
    })
    expect(getCorsHeaders("https://underleaf.xyz")).toMatchObject({
      "Access-Control-Allow-Origin": "https://underleaf.xyz",
      "Access-Control-Allow-Credentials": "true",
    })
    expect(getCorsHeaders("https://x.com")).toEqual(expect.not.objectContaining({
      "Access-Control-Allow-Credentials": "true",
    }))
    expect(getCorsHeaders("https://x.com")["Access-Control-Allow-Origin"]).toBe("*")
    expect(getCorsHeaders("https://x.com").Vary).toBeUndefined()
  })

  it("getCorsHeaders keeps methods and allowed headers aligned with static defaults", () => {
    const headers = getCorsHeaders("https://example.com")
    expect(headers["Access-Control-Allow-Methods"]).toBe(corsHeaders["Access-Control-Allow-Methods"])
    expect(headers["Access-Control-Allow-Headers"]).toBe(corsHeaders["Access-Control-Allow-Headers"])
  })

  it("permits every custom desktop API header during a credentialed preflight", () => {
    const headers = getCorsHeaders("null")
    for (const name of ["x-user-id", "x-upload-type", "x-filename", "x-draft-id"]) {
      expect(headers["Access-Control-Allow-Headers"].toLowerCase()).toContain(name)
    }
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

  it("json lets caller headers override defaults", () => {
    const res = json(
      { error: "bad request" },
      400,
      {
        "Content-Type": "application/problem+json",
        "Access-Control-Allow-Origin": "https://trusted.example",
      },
    )

    expect(res.headers.get("Content-Type")).toBe("application/problem+json")
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://trusted.example")
    expect(res.headers.get("Access-Control-Allow-Methods")).toBe(corsHeaders["Access-Control-Allow-Methods"])
  })
})
