import { describe, expect, it } from "vitest"
import { claudeModelName, claudeVersions } from "./agent-models"

describe("Claude model versions", () => {
  it("names the newest version of each family", () => {
    expect(claudeVersions({
      additionalModelCostsCache: { "claude-haiku-4-5-20251001": {}, "claude-haiku-5-5": {}, "claude-opus-4-6": {}, "claude-opus-5-5": {} },
      additionalModelOptionsCache: [{ value: "claude-fable-5-2[1m]" }],
    })).toEqual({ haiku: "5.5", opus: "5.5", fable: "5.2" })
    expect(claudeVersions(undefined)).toEqual({})
  })

  it("turns a model id into a name", () => {
    expect(claudeModelName("claude-opus-5-5")).toBe("Opus 5.5")
    expect(claudeModelName("opus")).toBeUndefined()
  })
})
