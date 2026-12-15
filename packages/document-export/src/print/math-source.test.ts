import { describe, expect, it } from "vitest"
import { displayMathSource } from "./math-source"

describe("displayMathSource", () => {
  it("drops tags and keeps rows from numbering themselves, since the block carries the number", () => {
    expect(displayMathSource("x \\tag{3}")).toBe("x ")
    expect(displayMathSource("\\begin{align} a &= b \\\\ c &= d \\end{align}")).toBe("\\begin{align*} a &= b \\\\ c &= d \\end{align*}")
    expect(displayMathSource("\\begin{aligned} a \\end{aligned}")).toBe("\\begin{aligned} a \\end{aligned}")
    expect(displayMathSource("\\begin{gather*} a \\end{gather*}")).toBe("\\begin{gather*} a \\end{gather*}")
  })
})
