import { describe, expect, it } from "vitest"

import { splitTitle } from "./card-title"

const measure = (text: string) => text.length

describe("splitTitle", () => {
  it("leaves a title that fits in two lines", () => {
    expect(splitTitle("Annual report", 20, measure)).toBeNull()
    expect(splitTitle("Grant application 2027", 18, measure)).toBeNull()
  })

  it("keeps the ending of a long title", () => {
    expect(splitTitle("Grant application draft for the research council 2027", 18, measure)).toEqual({ tail: "council 2027" })
    expect(splitTitle("Grant application draft for the 2027 final", 18, measure)).toEqual({ tail: "for the 2027 final" })
  })

  it("cuts inside a word longer than a line", () => {
    expect(splitTitle("a".repeat(30) + "_version_final", 14, measure)).toEqual({ tail: "_version_final" })
  })
})
