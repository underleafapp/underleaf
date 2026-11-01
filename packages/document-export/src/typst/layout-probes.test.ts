import { describe, expect, it } from "vitest"
import { layoutProbeDiagnostics, tableCheck } from "./layout-probes"

describe("layoutProbeDiagnostics", () => {
  it("reports one warning per block and overflowing part, listing every page", () => {
    expect(layoutProbeDiagnostics([
      { block: "inv", marker: "overflow:amount", page: 2 },
      { block: "inv", marker: "overflow:amount", page: 1 },
      { block: "inv", marker: "overflow:amount", page: 2 },
      { block: "other", marker: "overflow:amount", page: 1 },
    ])).toEqual([
      { severity: "warning", phase: "layout", blockId: "inv", message: 'Content in "amount" is wider than the space available on pages 1, 2; text may overlap.' },
      { severity: "warning", phase: "layout", blockId: "other", message: 'Content in "amount" is wider than the space available on page 1; text may overlap.' },
    ])
  })

  it("reports spans whose ends land on different pages", () => {
    expect(layoutProbeDiagnostics([
      { block: "inv", marker: "row:2:start", page: 1 },
      { block: "inv", marker: "row:2:end", page: 2 },
      { block: "inv", marker: "summary:start", page: 3 },
      { block: "inv", marker: "summary:end", page: 4 },
      { block: "inv", marker: "row:3:start", page: 2 },
      { block: "inv", marker: "row:3:end", page: 2 },
    ]).map(({ message }) => message)).toEqual([
      "Line item 3 is split across pages 1–2.",
      "The summary section is split across pages 3–4.",
    ])
  })

  it("ignores malformed probes and spans missing an end", () => {
    expect(layoutProbeDiagnostics([
      null, "overflow:x", { block: "a", marker: "overflow:x", page: 0 }, { block: 1, marker: "overflow:x", page: 1 },
      { block: "a", marker: "row:0:start", page: 1 }, { block: "a", marker: "unknown", page: 1 },
    ])).toEqual([])
  })

  it("writes a table width check with one array per column", () => {
    expect(tableCheck("t1", [["Long\\_word"], []], ["0pt", "300pt"])).toBe('#ul-check-table("t1", (([Long\\_word],), ()), (0pt, 300pt))')
    expect(tableCheck("t2", [["abc"]], ["0pt"])).toBe('#ul-check-table("t2", (([abc],),), (0pt,))')
  })
})
