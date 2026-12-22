import { render } from "pele"
import { describe, expect, it } from "vitest"
import { renderFitted } from "./mermaid-fit"

const nodeIds = (svg: string) => [...svg.matchAll(/<g class="pele-node[^>]*? data-id="([^"]*)"/g)].map((match) => match[1]!).sort()
const edgeIds = (svg: string) => [...svg.matchAll(/<g class="pele-edge[ "][^>]*?data-id="([^"]*)"/g)].map((match) => match[1]!).sort()
const steps = (count: number) => Array.from({ length: count }, (_, index) => `s${index}[Step number ${index}]`)
/** The size a 16 px label prints at in the text column. */
const printedText = ({ width, height }: { width: number; height: number }) => 16 * Math.min(0.9, 640 / width, 397 / height)

describe("renderFitted", () => {
  it("leaves a diagram that is readable as written alone", () => {
    const source = "flowchart LR\n  A[One] --> B[Two] --> C[Three]"
    expect(renderFitted(source, {}).svg).toBe(render(source).svg)
  })

  it.each(["LR", "TD"])("wraps a long %s chain into rows with every step and arrow", (direction) => {
    const source = `flowchart ${direction}\n  ${steps(10).join(" --> ")}`
    const written = render(source)
    const fitted = renderFitted(source, {})
    expect(printedText(written)).toBeLessThan(8)
    expect(printedText(fitted)).toBeGreaterThan(11)
    expect(nodeIds(fitted.svg)).toEqual(nodeIds(written.svg))
    expect(edgeIds(fitted.svg)).toEqual(edgeIds(written.svg))
  })

  it("keeps the label, weight and head of an arrow between rows", () => {
    const source = `flowchart LR\n  ${steps(10).join(" ==>|then| ")}`
    const { svg } = renderFitted(source, {})
    expect(svg).toMatch(/viewBox="0 0 \d+ \d+"/)
    expect(svg.match(/>then</g)).toHaveLength(9)
    expect(svg.match(/stroke-width="2.5"/g)).toHaveLength(9)
    expect(svg.match(/class="pele-marker"/g)).toHaveLength(9)
  })

  it("draws a cycle's return arrow around the rows, starting at the first step", () => {
    const source = `flowchart TD\n  ${steps(9).join(" --> ")} -->|again| s0`
    const fitted = renderFitted(source, {})
    expect(printedText(fitted)).toBeGreaterThan(11)
    expect(edgeIds(fitted.svg)).toEqual(edgeIds(render(source).svg))
    expect(fitted.svg.match(/>again</g)).toHaveLength(1)
    expect(nodeIds(fitted.svg.slice(0, fitted.svg.indexOf("<g transform=\"translate(0,")))).toContain("s0")
  })

  it("wraps a state diagram and keeps its notes and composite states whole", () => {
    const source = `stateDiagram-v2
  [*] --> Received
  Received --> Validated: schema is ok
  Validated --> Working
  state Working {
    Parse --> Index
  }
  Working --> Stored
  Stored --> Notified
  Notified --> Closed
  note right of Closed: kept for a year
  Closed --> [*]`
    const fitted = renderFitted(source, {})
    expect(printedText(fitted)).toBeGreaterThan(11)
    expect(nodeIds(fitted.svg)).toEqual(nodeIds(render(source).svg))
    expect(edgeIds(fitted.svg)).toEqual(edgeIds(render(source).svg))
    expect(fitted.svg).toContain("kept for a year")
  })

  it("runs a long subgraph over several rows inside one box with one title", () => {
    const source = `flowchart TD
  A[Body Tissues] --> B[Venae Cavae]
  subgraph R[Right Heart and Pulmonary Circuit]
    B --> C[Right Atrium] -->|Tricuspid Valve| D[Right Ventricle] -->|Pulmonary Valve| E[Pulmonary Arteries] --> F[Lungs]
  end
  F --> G[Pulmonary Veins]
  subgraph L[Left Heart and Systemic Circuit]
    G --> H[Left Atrium] -->|Mitral Valve| I[Left Ventricle] -->|Aortic Valve| J[Aorta] --> K[Arteries] --> M[Capillaries] --> P[Veins]
  end
  P --> A`
    const written = render(source)
    const fitted = renderFitted(source, {})
    expect(fitted.width).toBeLessThan(800)
    expect(fitted.height).toBeLessThan(written.height / 2)
    expect(nodeIds(fitted.svg)).toEqual(nodeIds(written.svg))
    expect(edgeIds(fitted.svg)).toEqual(edgeIds(written.svg))
    expect(fitted.svg.match(/>Right Heart and Pulmonary Circuit</g)).toHaveLength(1)
    expect(fitted.svg.match(/>Left Heart and Systemic Circuit</g)).toHaveLength(1)
  })

  it("lays a diagram out for half the column when it is drawn that narrow", () => {
    const source = `flowchart LR\n  ${steps(6).join(" --> ")}`
    const narrow = renderFitted(source, { narrow: true })
    expect(narrow.width).toBeLessThan(400)
    expect(narrow.width).toBeLessThan(renderFitted(source, {}).width)
    expect(nodeIds(narrow.svg)).toEqual(nodeIds(render(source).svg))
  })

  it("does not cut a tree into rows", () => {
    const leaves = Array.from({ length: 14 }, (_, index) => `  root --> leaf${index}[Department ${index}]`).join("\n")
    const { svg } = renderFitted(`flowchart TD\n${leaves}`, {})
    expect(svg).not.toContain("<g transform=\"translate(0,")
  })

  it("never loses a step or an arrow, whatever the graph", () => {
    let seed = 7
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below
    for (let round = 0; round < 150; round++) {
      const count = 4 + random(14)
      const lines = steps(count).map((step) => `  ${step}`)
      for (let index = 1; index < count; index++) {
        // Mostly a chain, with branches, joins, loops and groups.
        const from = random(5) === 0 ? random(index) : index - 1
        lines.push(`  s${from} ${["-->", "-.->", "==>", "<-->", "-->|yes|"][random(5)]} s${index}`)
      }
      for (let extra = random(3); extra > 0; extra--) lines.push(`  s${random(count)} --> s${random(count)}`)
      if (random(3) === 0) {
        const first = 1 + random(count - 2)
        lines.push(`  subgraph g[Group]\n${steps(count).slice(first, first + 2 + random(6)).map((step) => `    ${step}`).join("\n")}\n  end`)
      }
      const source = `flowchart ${["LR", "TD", "BT"][random(3)]}\n${lines.join("\n")}`
      const { svg } = renderFitted(source, {})
      expect(nodeIds(svg), source).toEqual(nodeIds(render(source).svg))
      expect(edgeIds(svg), source).toEqual(edgeIds(render(source).svg))
      expect(svg, source).not.toContain("NaN")
    }
  })
})
