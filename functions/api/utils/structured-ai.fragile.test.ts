// @vitest-environment node
import { describe, expect, it } from "vitest"
import { extractJson, parseStructuredOutput } from "./structured-ai"

describe("structured AI misleading delimiter recovery", () => {
  it("skips an invalid bracketed prose fragment before a valid object", () => {
    expect(extractJson('Use [these fields] when reading the result. Data: {"ok":true}')).toEqual({
      ok: true,
    })
  })

  it("skips a balanced malformed object before a later valid array", () => {
    expect(extractJson('{not-json} ignored, actual output: [1,2,3]')).toEqual([1, 2, 3])
  })

  it("can recover a valid table after markdown-like prose brackets", () => {
    const result = parseStructuredOutput(
      "table",
      'Columns [name, score] are below. {"headers":["Name","Score"],"rows":[["A","10"]]}',
    )

    expect(result).toEqual({
      ok: true,
      data: { headers: ["Name", "Score"], rows: [["A", "10"]] },
    })
  })

  it("still returns null when every balanced candidate is invalid", () => {
    expect(extractJson('bad [not json] and {also:not-json}')).toBeNull()
  })
})
