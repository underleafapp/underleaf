import { describe, it, expect } from "vitest"
import { getDefaultBlockName, type BlockType } from "./block"

describe("getDefaultBlockName", () => {
  const cases: [BlockType, string][] = [
    ["cover", "Cover Page"],
    ["section", "Section"],
    ["code", "Code Block"],
    ["image", "Image"],
    ["problem", "Problem"],
    ["table", "Table"],
    ["toc", "Table of Contents"],
    ["appendix", "Appendix"],
    ["hr", "Horizontal Rule"],
    ["pagebreak", "Page Break"],
    ["math", "Math Equation"],
    ["barchart", "Bar Chart"],
    ["definition", "Definition"],
  ]

  for (const [type, expected] of cases) {
    it(`returns "${expected}" for "${type}"`, () => {
      expect(getDefaultBlockName(type)).toBe(expected)
    })
  }
})
