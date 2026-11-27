import { describe, expect, it } from "vitest"
import { resolveTheme } from "@underleaf/document-core/theme"
import { bakePeleVariables, documentMermaidLook, mermaidLookOf, renderMermaidSvg } from "./mermaid-svg"

const FLOWCHART = "flowchart LR\n  A[Line one<br/>Line two] --> B{Choice}\n  B -->|yes| C[End]\n  style C fill:#f9f"

describe("renderMermaidSvg", () => {
  it("draws every label as svg text and leaves no css variables", () => {
    const { svg, width, height } = renderMermaidSvg(FLOWCHART)
    expect(width).toBeGreaterThan(0)
    expect(height).toBeGreaterThan(0)
    expect(svg.toLowerCase()).not.toContain("foreignobject")
    expect(svg).not.toContain("var(")
    expect(svg).toContain(">Line one<")
    expect(svg).toContain(">Line two<")
  })

  it("draws a default-theme diagram in the document's colors and font", () => {
    const theme = resolveTheme({ style: { accent: "#aa3300" } })
    const { svg } = renderMermaidSvg(FLOWCHART, { look: mermaidLookOf(theme, "Inter") })
    expect(svg).toContain(theme.accent)
    expect(svg).toContain("font-family:'Inter', sans-serif")
  })

  it("keeps a named theme's colors on its own background", () => {
    const look = documentMermaidLook({ style: { accent: "#aa3300" } })
    const { svg } = renderMermaidSvg(FLOWCHART, { theme: "dark", look })
    expect(svg).toContain("background:#1f2020")
    expect(svg).not.toContain("#aa3300")
  })

  it("renders the other diagram families", () => {
    for (const source of [
      "sequenceDiagram\n  Alice->>Bob: Hi\n  Bob-->>Alice: Hello",
      "classDiagram\n  Animal <|-- Duck",
      "pie title Pets\n  \"Dogs\" : 3\n  \"Cats\" : 1",
      "stateDiagram-v2\n  [*] --> Still\n  Still --> [*]",
      "erDiagram\n  CUSTOMER ||--o{ ORDER : places",
      "gantt\n  dateFormat YYYY-MM-DD\n  section S\n  Task :a1, 2024-01-01, 30d",
    ]) {
      expect(renderMermaidSvg(source).svg).not.toContain("var(")
    }
  })

  it("throws with the failing line for bad source", () => {
    expect(() => renderMermaidSvg("flowchart LR\n  A -->")).toThrow(/line 2/)
    expect(() => renderMermaidSvg("  ")).toThrow("empty")
  })
})

describe("bakePeleVariables", () => {
  it("turns a css corner radius into attributes and keeps a node's own style", () => {
    const svg = '<svg style="--_r:var(--pele-radius,4px)"><rect style="rx:var(--_r);fill:red;"/></svg>'
    expect(bakePeleVariables(svg, { radius: "6px" })).toBe('<svg style=""><rect rx="6" ry="6" style="fill:red;"/></svg>')
  })

  it("keeps an injected value inside its attribute", () => {
    const svg = '<svg style="font-family:var(--pele-font,sans-serif)"></svg>'
    expect(bakePeleVariables(svg, {}, '"Evil"><script>')).toBe("<svg style=\"font-family:'Evil'script\"></svg>")
  })
})
