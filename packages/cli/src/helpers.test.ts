import { describe, expect, it } from "vitest"
import { parseTargetString } from "./helpers"

describe("CLI target resolution", () => {
  it("resolves a relative file target inside the configured project root", () => {
    expect(parseTargetString("file:draft.underleaf", "/tmp/underleaf-project")).toEqual({
      kind: "local",
      path: "/tmp/underleaf-project/draft.underleaf",
    })
  })

  it("accepts a bare path as a local file", () => {
    expect(parseTargetString("notes/draft.underleaf", "/tmp/underleaf-project")).toEqual({
      kind: "local",
      path: "/tmp/underleaf-project/notes/draft.underleaf",
    })
  })
})
