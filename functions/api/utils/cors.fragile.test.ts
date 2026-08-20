// @vitest-environment node
import { describe, expect, it } from "vitest"
import { corsHeaders, getCorsHeaders, json } from "./cors"

describe("CORS mutation coverage", () => {
  it("allows every HTTP method used by API mutation handlers, including PATCH", () => {
    const expected = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
    const methods = corsHeaders["Access-Control-Allow-Methods"].split(",").map((m) => m.trim())

    expect(new Set(methods)).toEqual(new Set(expected))
  })

  it("keeps reflected-origin preflight methods in sync with static JSON responses", () => {
    expect(getCorsHeaders("https://app.example.com")["Access-Control-Allow-Methods"])
      .toBe(corsHeaders["Access-Control-Allow-Methods"])
  })

  it("lets callers override CORS headers explicitly when required", () => {
    const response = json({ ok: true }, 200, {
      "Access-Control-Allow-Origin": "https://specific.example.com",
      "Access-Control-Allow-Methods": "GET",
    })

    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://specific.example.com")
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe("GET")
  })

  it("serializes null and primitive JSON values consistently", async () => {
    expect(await json(null).text()).toBe("null")
    expect(await json(false).text()).toBe("false")
    expect(await json(0).text()).toBe("0")
    expect(await json("x").text()).toBe('"x"')
  })
})
