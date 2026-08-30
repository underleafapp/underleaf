// @vitest-environment node
import { describe, it, expect } from "vitest"
import {
  topScoreExpression,
  decodeMarketplaceCursor,
  encodeMarketplaceCursor,
  TOP_SCORE_USAGE_WEIGHT,
  TOP_SCORE_GRAVITY,
  TOP_SCORE_HOURS_OFFSET,
} from "./ranking"

describe("topScoreExpression", () => {
  it("weights upvotes, usage, and hour-based age", () => {
    const expr = topScoreExpression()
    expect(expr).toContain("upvotes + usage_count *")
    expect(expr).toContain(String(TOP_SCORE_USAGE_WEIGHT))
    expect(expr).toContain(String(TOP_SCORE_GRAVITY))
    expect(expr).toContain(String(TOP_SCORE_HOURS_OFFSET))
    expect(expr).toContain("pow(")
    expect(expr).toContain("unixepoch() - created_at")
    expect(expr).toContain("/ 3600")
  })
})

describe("marketplace cursors", () => {
  it("round-trips numeric cursors", () => {
    const encoded = encodeMarketplaceCursor({ id: "tmpl-1", value: 2.5 })
    expect(decodeMarketplaceCursor(encoded)).toEqual({ id: "tmpl-1", value: 2.5 })
  })

  it("round-trips string cursors (name sort)", () => {
    const encoded = encodeMarketplaceCursor({ id: "tmpl-1", value: "Lab Report" })
    expect(decodeMarketplaceCursor(encoded)).toEqual({ id: "tmpl-1", value: "Lab Report" })
  })

  it("round-trips the leading featured key", () => {
    const encoded = encodeMarketplaceCursor({ id: "tmpl-1", value: "Alpha", featured: 1 })
    expect(decodeMarketplaceCursor(encoded)).toEqual({ id: "tmpl-1", value: "Alpha", featured: 1 })
  })

  it("rejects invalid base64", () => {
    expect(decodeMarketplaceCursor("not-valid-base64!")).toBeNull()
  })

  it("rejects malformed payloads", () => {
    expect(decodeMarketplaceCursor(btoa(JSON.stringify({ id: 42, value: 1 })))).toBeNull()
    expect(decodeMarketplaceCursor(btoa(JSON.stringify({ id: "x" })))).toBeNull()
    expect(decodeMarketplaceCursor(btoa(JSON.stringify({ id: "x", value: null })))).toBeNull()
    expect(decodeMarketplaceCursor(btoa(JSON.stringify("garbage")))).toBeNull()
  })
})
