import { describe, expect, it } from "vitest"
import { parseTargetString } from "./helpers"

describe("CLI target resolution", () => {
  it("resolves a relative file target inside the configured project root", () => {
    expect(parseTargetString("file:draft.underleaf", undefined, "/tmp/underleaf-project")).toEqual({
      kind: "local",
      path: "/tmp/underleaf-project/draft.underleaf",
    })
  })

  it("does not reinterpret an explicit cloud profile as part of a document ID", () => {
    expect(parseTargetString("cloud:personal/draft-1", "personal")).toEqual({
      kind: "cloud",
      profile: "personal",
      documentId: "draft-1",
    })
    expect(() => parseTargetString("cloud:personal/draft-1", "work")).toThrow(
      "Cloud target profile 'personal' conflicts with '--profile work'.",
    )
  })
})
