import { describe, expect, it } from "vitest"

import { diffInlineText } from "./diff"

describe("document diff", () => {
  it("produces deterministic inline word-level tokens", () => {
    expect(diffInlineText("hello world", "hello brave world").tokens).toEqual([
      { type: "equal", text: "hello " },
      { type: "added", text: "brave " },
      { type: "equal", text: "world" },
    ])
  })
})
