import { describe, expect, it } from "vitest"

import { diffInlineText } from "./diff"

function paragraph(id: string, text: string) {
  return { id, type: "p", children: [{ text }] }
}

function documentData(overrides: Record<string, unknown> = {}) {
  return {
    content: [paragraph("one", "One"), paragraph("two", "Two")],
    title: "Draft",
    publishing: {},
    variables: [],
    ...overrides,
  }
}

describe("document diff", () => {

  it("produces deterministic inline word-level tokens", () => {
    expect(diffInlineText("hello world", "hello brave world").tokens).toEqual([
      { type: "equal", text: "hello " },
      { type: "added", text: "brave " },
      { type: "equal", text: "world" },
    ])
  })
})
