import { describe, expect, it } from "vitest"
import { buildLines, type RawFragment } from "./line-model"
import { classifyPage } from "./classify"

function frag(text: string, x: number, y: number, opts: Partial<RawFragment> = {}): RawFragment {
  return {
    text,
    x,
    y,
    width: text.length * 8,
    height: 10,
    bold: false,
    size: 10,
    ...opts,
  }
}

function line(text: string, y: number, opts: Partial<RawFragment> = {}): RawFragment {
  return frag(text, 20, y, opts)
}

describe("classifyPage", () => {
  it("classifies plain paragraphs", () => {
    const items = classifyPage(buildLines([
      line("The quick brown fox", 0),
      line("jumps over the lazy dog.", 16),
    ]), 1)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      kind: "paragraph",
      page: 1,
      confidence: "high",
      engine: "text",
      text: "The quick brown fox jumps over the lazy dog.",
    })
  })

  it("splits paragraphs on large line gaps", () => {
    const items = classifyPage(buildLines([
      line("First paragraph", 0),
      line("still first paragraph", 16),
      line("First paragraph end", 32),
      line("Second paragraph", 60),
      line("Second paragraph end", 76),
    ]), 1)
    expect(items).toHaveLength(2)
    expect(items.map((i) => i.kind)).toEqual(["paragraph", "paragraph"])
    expect(items[0]).toMatchObject({ text: "First paragraph still first paragraph First paragraph end" })
    expect(items[1]).toMatchObject({ text: "Second paragraph Second paragraph end" })
  })

  it("detects headings with levels from size ratios", () => {
    const items = classifyPage(buildLines([
      line("Huge Title", 0, { size: 24, bold: true }),
      line("Section", 40, { size: 18, bold: true }),
      line("Body text one here", 70, { size: 12 }),
      line("Body text two here", 86, { size: 12 }),
      line("Body text three here", 102, { size: 12 }),
    ]), 1)
    expect(items).toHaveLength(3)
    expect(items[0]).toMatchObject({ kind: "heading", level: 1, text: "Huge Title", confidence: "high" })
    expect(items[1]).toMatchObject({ kind: "heading", level: 2, text: "Section" })
    expect(items[2]).toMatchObject({ kind: "paragraph" })
  })

  it("does not treat bold body-size lines as headings", () => {
    const items = classifyPage(buildLines([
      line("Bold but body-sized", 0, { bold: true, size: 10 }),
      line("regular", 16),
    ]), 1)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: "paragraph" })
  })

  it("detects bullet lists and merges continuation lines", () => {
    const items = classifyPage(buildLines([
      line("• first item", 0),
      line("  wrapped continuation", 16),
      line("• second item", 32),
    ]), 1)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      kind: "list",
      ordered: false,
      items: ["first item wrapped continuation", "second item"],
      confidence: "high",
    })
  })

  it("detects ordered lists", () => {
    const items = classifyPage(buildLines([
      line("1. one", 0),
      line("2. two", 16),
    ]), 1)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: "list", ordered: true, items: ["one", "two"] })
  })

  it("preserves the first number of an ordered list", () => {
    const items = classifyPage(buildLines([
      line("3. three", 0),
      line("4. four", 16),
    ]), 1)
    expect(items[0]).toMatchObject({ kind: "list", ordered: true, start: 3 })
  })

  it("keeps em-dashes that are not list bullets", () => {
    const items = classifyPage(buildLines([
      line("The result—shown below—is clear.", 0),
    ]), 1)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: "paragraph", text: "The result—shown below—is clear." })
  })

  it("detects tables from aligned fragment starts", () => {
    const items = classifyPage(buildLines([
      frag("Name", 20, 0, { bold: true }),
      frag("Age", 100, 0, { bold: true }),
      frag("Alice", 20, 16),
      frag("30", 100, 16),
      frag("Bob", 20, 32),
      frag("42", 100, 32),
    ]), 1)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      kind: "table",
      confidence: "medium",
      headers: ["Name", "Age"],
      rows: [["Alice", "30"], ["Bob", "42"]],
    })
  })

  it("treats unaligned multi-fragment lines as paragraphs", () => {
    const items = classifyPage(buildLines([
      frag("justified text starts here", 20, 0),
      frag("and continues", 200, 0),
      frag("more", 20, 16),
      frag("text", 300, 16),
    ]), 1)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: "paragraph" })
  })

  it("detects display math lines", () => {
    const items = classifyPage(buildLines([
      line("∫₀¹ x² dx", 0),
      line("Explanation follows.", 24),
    ]), 1)
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ kind: "math", display: true })
    expect(items[1]).toMatchObject({ kind: "paragraph" })
  })

  it("keeps prose equations as paragraphs", () => {
    const items = classifyPage(buildLines([
      line("where x = 1 and y = 2", 0),
    ]), 1)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: "paragraph" })
  })

  it("detects monospace indented code blocks", () => {
    const items = classifyPage(buildLines([
      frag("  def hello():", 24, 0, { monospace: true, size: 10 }),
      frag("      return 42", 32, 16, { monospace: true }),
      frag("  print(hello())", 24, 32, { monospace: true }),
    ]), 1)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      kind: "code",
      confidence: "medium",
      code: "  def hello():\n      return 42\n  print(hello())",
    })
  })

  it("does not treat indented prose as code", () => {
    const items = classifyPage(buildLines([
      line("  indented quote prose", 0),
      line("  more prose", 16),
      line("  and more", 32),
    ]), 1)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: "paragraph" })
  })

  it("merges consecutive math lines into one equation", () => {
    const items = classifyPage(buildLines([
      line("∫₀¹ x² dx = 1/3", 0),
      line("≈ 0.333", 16),
    ]), 1)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: "math" })
  })

  it("handles an empty page", () => {
    expect(classifyPage([], 1)).toEqual([])
  })

  it("skips whitespace-only lines", () => {
    const items = classifyPage(buildLines([line("   ", 0)]), 1)
    expect(items).toHaveLength(0)
  })
})
