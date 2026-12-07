import { describe, expect, it } from "vitest"
import { openComments, parseComments } from "./comments-store"

describe("parseComments", () => {
  it("keeps well-formed comments and drops the rest", () => {
    const parsed = parseComments({ version: 1, comments: [
      { id: "a", blockId: "b1", body: "Tighten this", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "c", blockId: "b2", body: "Cite a source", createdAt: "2026-01-02T00:00:00.000Z", done: true },
      { id: 3, blockId: "b3", body: "bad" },
      "nope",
    ] })
    expect(parsed.map((c) => c.id)).toEqual(["a", "c"])
    expect(openComments(parsed).map((c) => c.id)).toEqual(["a"])
  })
  it("reads a missing or broken file as no comments", () => {
    expect(parseComments(null)).toEqual([])
    expect(parseComments({ comments: "x" })).toEqual([])
  })
})
