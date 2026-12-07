import { describe, expect, it } from "vitest"
import { applyLineGaps, clearLineGaps, engineLineGaps } from "./block-geometry"

/** A paragraph the engine broke into lines: every line after the first starts with a break leaf. */
function paragraph(lineCount: number): HTMLElement {
  const inner = document.createElement("p")
  for (let line = 1; line <= lineCount; line += 1) {
    if (line > 1) {
      const leaf = document.createElement("span")
      leaf.className = "ul-line-break"
      leaf.dataset.ulBreak = String(line)
      inner.append(leaf)
    }
    inner.append(document.createTextNode(`line ${line} `))
  }
  return inner
}

describe("engineLineGaps", () => {
  it("opens each gap above the line after the split", () => {
    const inner = paragraph(4)
    expect(engineLineGaps(inner, [20, 40, 60, 80], [{ offset: 40, size: 99 }])).toEqual([{ line: "3", size: 99 }])
  })

  it("leaves a block whose lines disagree with its breaks to the float", () => {
    expect(engineLineGaps(paragraph(4), [20, 40, 60], [{ offset: 40, size: 99 }])).toBeUndefined()
    expect(engineLineGaps(paragraph(4), [20, 40, 60, 80], [{ offset: 50, size: 99 }])).toBeUndefined()
    expect(engineLineGaps(paragraph(1), [20], [{ offset: 20, size: 99 }])).toBeUndefined()
  })

  it("sets and clears the gap variables on the block", () => {
    const inner = paragraph(4)
    applyLineGaps(inner, [{ line: "3", size: 99 }])
    expect(inner.style.getPropertyValue("--pv-gap-line-3")).toBe("99px")
    expect(inner.style.getPropertyValue("--pv-break-line-3")).toBe("block")
    applyLineGaps(inner, [{ line: "4", size: 50 }])
    expect(inner.style.getPropertyValue("--pv-gap-line-3")).toBe("")
    expect(inner.style.getPropertyValue("--pv-gap-line-4")).toBe("50px")
    clearLineGaps(inner)
    expect(inner.style.getPropertyValue("--pv-gap-line-4")).toBe("")
    expect(inner.dataset.pvGapLines).toBeUndefined()
  })
})
