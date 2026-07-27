import { describe, it, expect } from "vitest"
import {
  renderSection, renderCode, renderTable, renderHr, renderProblem,
  renderCallout, renderDefinition, renderBlockquote, renderContact,
  renderExperience, renderEducation, renderProject, renderList,
  renderFootnote, renderRef, renderBibliography, renderShape,
} from "./block-variants"

describe("renderSection", () => {
  it("renders plain section with heading and content", () => {
    const result = renderSection({ heading: "Intro", content: "Hello world" })
    expect(result).toContain("= Intro")
    expect(result).toContain("Hello world")
  })

  it("renders decorative variant", () => {
    const result = renderSection({ heading: "Deco", content: "Content" }, "decorative")
    expect(result).toContain("4f46e5")
    expect(result).toContain("Deco")
    expect(result).toContain("Content")
  })

  it("respects heading level", () => {
    expect(renderSection({ heading: "H", content: "", level: 2 })).toContain("== H")
    expect(renderSection({ heading: "H", content: "", level: 3 })).toContain("=== H")
  })

  it("uses level 1 by default", () => {
    expect(renderSection({ heading: "H", content: "" })).toContain("= H")
  })

  it("aligns content when alignment provided", () => {
    const result = renderSection({ heading: "H", content: "text", alignment: "right" })
    expect(result).toContain("align(right)")
  })

  it("escapes special characters in heading", () => {
    const result = renderSection({ heading: "$pecial", content: "" })
    expect(result).toContain("\\$pecial")
  })
})

describe("renderCode", () => {
  it("renders code block with language", () => {
    const result = renderCode({ language: "ts", code: "const x = 1" })
    expect(result).toContain("```ts")
    expect(result).toContain("1 │ const x = 1")
  })

  it("defaults to text language", () => {
    const result = renderCode({ language: "", code: "plain" })
    expect(result).toContain("```text")
    expect(result).toContain("1 │ plain")
  })

  it("renders code block with line numbers", () => {
    const result = renderCode({ language: "js", code: "a\nb\nc" })
    expect(result).toBe("```js\n1 │ a\n2 │ b\n3 │ c\n```")
  })

  it("renders code block without line numbers when disabled", () => {
    const result = renderCode({ language: "js", code: "a" }, undefined, { lineNumbers: false })
    expect(result).toBe("```js\na\n```")
  })

  it("renders code block without wrapping figure", () => {
    const result = renderCode({ language: "js", code: "a" })
    expect(result).toBe("```js\n1 │ a\n```")
  })
})

describe("renderTable", () => {
  it("renders default table with headers and rows", () => {
    const result = renderTable({ caption: "", headers: ["A", "B"], rows: [["1", "2"]], showHeader: true })
    expect(result).toContain("#table(")
    expect(result).toContain("0.5pt")
    expect(result).toContain("A")
    expect(result).toContain("1")
  })

  it("renders minimal variant without strokes", () => {
    const result = renderTable({ caption: "", headers: ["A"], rows: [["1"]] }, "minimal")
    expect(result).toContain("stroke: none")
  })

  it("wraps in figure when caption provided", () => {
    const result = renderTable({ caption: "My Table", headers: [], rows: [] })
    expect(result).toContain("#figure(")
    expect(result).toContain("My Table")
  })

  it("handles showHeader=false", () => {
    const result = renderTable({ caption: "", headers: ["A"], rows: [["1"]], showHeader: false })
    expect(result).not.toContain("table.cell")
  })

  it("handles empty rows", () => {
    const result = renderTable({ caption: "", headers: [], rows: [] })
    expect(result).toContain("columns: (auto)")
  })
})

describe("renderHr", () => {
  it("renders default line", () => {
    expect(renderHr()).toContain("#line(length: 100%, stroke: 0.5pt)")
  })

  it("renders dashed variant", () => {
    expect(renderHr("dashed")).toContain("dashed")
  })

  it("renders dotted variant", () => {
    expect(renderHr("dotted")).toContain("dotted")
  })

  it("renders thick variant", () => {
    expect(renderHr("thick")).toContain("3pt")
  })

  it("renders spacer variant", () => {
    expect(renderHr("spacer")).toContain("#v(1em)")
  })
})

describe("renderProblem", () => {
  it("renders standard variant", () => {
    const result = renderProblem({ number: 1, question: "What?", solution: "Ans" })
    expect(result).toContain("== Problem 1")
    expect(result).toContain("What?")
    expect(result).toContain("Ans")
  })

  it("renders compact variant", () => {
    const result = renderProblem({ number: 2, question: "Q?", solution: "A." }, "compact")
    expect(result).toContain("**Problem 2**")
    expect(result).toContain("*A.*")
  })

  it("renders boxed variant", () => {
    const result = renderProblem({ number: 3, question: "Query?", solution: "Answer" }, "boxed")
    expect(result).toContain("block(stroke: 1pt")
    expect(result).toContain("Problem 3")
    expect(result).toContain("Query?")
    expect(result).toContain("Answer")
  })
})
