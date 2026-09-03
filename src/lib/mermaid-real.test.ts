// @vitest-environment jsdom
import { describe, it, expect } from "vitest"

// jsdom's SVG implementation lacks the text measurement APIs mermaid relies
// on (getComputedTextLength / getBBox). Patch whichever prototype chain jsdom
// uses for svg elements so the real renderer can run headlessly.
function patchSvgTextMeasurement() {
  const node = document.createElementNS("http://www.w3.org/2000/svg", "text")
  let proto: object | null = Object.getPrototypeOf(node)
  while (proto && proto !== Object.prototype) {
    if (!("getComputedTextLength" in proto)) {
      Object.defineProperty(proto, "getComputedTextLength", {
        value: function (this: SVGElement) {
          return (this.textContent ?? "").length * 7
        },
        configurable: true,
      })
    }
    if (!("getBBox" in proto)) {
      Object.defineProperty(proto, "getBBox", {
        value: function (this: SVGElement) {
          const textLength = (this.textContent ?? "").length * 7
          return { x: 0, y: 0, width: Math.max(textLength, 20), height: 20 }
        },
        configurable: true,
      })
    }
    proto = Object.getPrototypeOf(proto)
  }
}

describe("real mermaid render config", { timeout: 60_000 }, () => {
  it("renders flowchart labels as svg text, not html foreign objects", async () => {
    patchSvgTextMeasurement()
    const mermaid = (await import("mermaid")).default
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "default",
      htmlLabels: false,
    })
    const { svg } = await mermaid.render(
      "mermaid-regression",
      "flowchart LR\n  A[Add a block] --> B[Edit its content]\n  B --> C[Export the PDF]",
    )
    expect(svg).toContain("<text")
    expect(svg.toLowerCase()).not.toContain("<foreignobject")
  })

  it("keeps multi-line <br> labels as separate text lines with htmlLabels: false", async () => {
    patchSvgTextMeasurement()
    const mermaid = (await import("mermaid")).default
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "default",
      htmlLabels: false,
    })
    const { svg } = await mermaid.render(
      "mermaid-br-labels",
      "flowchart LR\n  A[Line one<br/>Line two] --> B[End]",
    )
    expect(svg.toLowerCase()).not.toContain("foreignobject")
    expect(svg).not.toMatch(/<br[^>]*>/i)
    const labelText = [...svg.matchAll(/<text[\s\S]*?<\/text>/g)].find((m) => m[0].includes(" two"))
    expect(labelText).toBeDefined()
    expect(labelText![0].match(/class="text-outer-tspan row"/g) ?? []).toHaveLength(2)
  })
})
