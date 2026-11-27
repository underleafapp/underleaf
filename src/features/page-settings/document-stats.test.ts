import { describe, expect, it } from "vitest"

import { documentStats } from "./document-stats"

const p = (...children: unknown[]) => ({ type: "p", children })

describe("documentStats", () => {
  it("counts words and characters in prose, across inline elements", () => {
    const stats = documentStats([
      { type: "h1", children: [{ text: "Results" }] },
      p({ text: "See " }, { type: "a", url: "x", children: [{ text: "the figure" }] }, { text: " below." }),
    ])
    expect(stats.words).toBe(5)
    expect(stats.characters).toBe("Results".length + "See the figure below.".length)
    expect(stats.headings).toBe(1)
    expect(stats.readingMinutes).toBe(1)
  })

  it("keeps table cells apart and skips code and bibliography", () => {
    const cell = (text: string) => ({ type: "td", children: [p({ text })] })
    const stats = documentStats([
      { type: "table", children: [{ type: "tr", children: [cell("alpha"), cell("beta")] }] },
      { type: "code_block", children: [{ type: "code_line", children: [{ text: "const x = 1" }] }] },
      { type: "img", url: "a.png", children: [{ text: "" }] },
      { type: "equation", texExpression: "x", children: [{ text: "" }] },
    ])
    expect(stats.words).toBe(2)
    expect(stats.tables).toBe(1)
    expect(stats.figures).toBe(1)
    expect(stats.equations).toBe(1)
  })

  it("reports no reading time for an empty document", () => {
    expect(documentStats([p({ text: "" })])).toMatchObject({ words: 0, readingMinutes: 0 })
  })
})
