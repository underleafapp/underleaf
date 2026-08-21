import { describe, expect, it } from "vitest"
import { buildLines, median, type RawFragment } from "./line-model"
import { reorderByColumns } from "./columns"
import { stripNoise, type PageLines } from "./noise"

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

function lineText(lines: { text: string }[]): string[] {
  return lines.map((l) => l.text)
}

describe("buildLines", () => {
  it("groups fragments on the same baseline into one line", () => {
    const lines = buildLines([frag("Hello", 0, 10), frag("world", 50, 10)])
    expect(lines).toHaveLength(1)
    expect(lines[0].text).toBe("Hello world")
    expect(lines[0].y).toBe(10)
    expect(lines[0].minX).toBe(0)
  })

  it("inserts a space only when the gap warrants it", () => {
    const tight = buildLines([frag("ab", 0, 10), frag("cd", 16, 10)])
    expect(tight[0].text).toBe("abcd")
    const spaced = buildLines([frag("ab", 0, 10), frag("cd", 30, 10)])
    expect(spaced[0].text).toBe("ab cd")
  })

  it("keeps side-by-side columns as separate lines", () => {
    const lines = buildLines([frag("left", 0, 10), frag("right", 300, 10)])
    expect(lines).toHaveLength(2)
    expect(lineText(lines)).toEqual(["left", "right"])
  })

  it("joins superscripts to their parent line", () => {
    const lines = buildLines([
      frag("x", 0, 10),
      frag("2", 8, 2, { height: 7, size: 7 }),
    ])
    expect(lines).toHaveLength(1)
    expect(lines[0].text).toBe("x2")
  })

  it("splits lines with different baselines", () => {
    const lines = buildLines([frag("top", 0, 0), frag("bottom", 0, 30)])
    expect(lines).toHaveLength(2)
    expect(lineText(lines)).toEqual(["top", "bottom"])
  })

  it("tracks bold and max size per line", () => {
    const lines = buildLines([
      frag("a", 0, 10, { bold: true, size: 14 }),
      frag("b", 10, 10, { size: 12 }),
    ])
    expect(lines[0].bold).toBe(true)
    expect(lines[0].size).toBe(14)
  })

  it("returns lines sorted by y", () => {
    const lines = buildLines([frag("b", 0, 30), frag("a", 0, 10)])
    expect(lineText(lines)).toEqual(["a", "b"])
  })

  it("handles empty input", () => {
    expect(buildLines([])).toEqual([])
  })

  it("keeps RTL fragments in right-to-left order", () => {
    const lines = buildLines([
      frag("א", 40, 10, { dir: "rtl" }),
      frag("ב", 20, 10, { dir: "rtl" }),
    ])
    expect(lines[0].text).toBe("אב")
    expect(lines[0].direction).toBe("rtl")
  })
})

describe("median", () => {
  it("computes the median of odd and even lists", () => {
    expect(median([1, 2, 3])).toBe(2)
    expect(median([1, 2, 3, 4])).toBe(2.5)
    expect(median([])).toBe(0)
  })
})

describe("reorderByColumns", () => {
  const pageWidth = 500

  it("leaves single-column pages unchanged", () => {
    const lines = buildLines([
      frag("one", 50, 0),
      frag("two", 50, 20),
      frag("three", 50, 40),
      frag("four", 50, 60),
      frag("five", 50, 80),
      frag("six", 50, 100),
    ])
    const out = reorderByColumns(lines, pageWidth)
    expect(lineText(out)).toEqual(["one", "two", "three", "four", "five", "six"])
  })

  it("reorders two columns left-first", () => {
    const lines = buildLines([
      frag("a1", 20, 0),
      frag("a2", 20, 20),
      frag("a3", 20, 40),
      frag("b1", 300, 0),
      frag("b2", 300, 20),
      frag("b3", 300, 40),
    ])
    const out = reorderByColumns(lines, pageWidth)
    expect(lineText(out)).toEqual(["a1", "a2", "a3", "b1", "b2", "b3"])
  })

  it("keeps full-width separators in flow and reorders sections around them", () => {
    const lines = buildLines([
      frag("Heading spans both columns", 0, 0, { width: 450 }),
      frag("a1", 20, 20),
      frag("b1", 300, 20),
      frag("a2", 20, 40),
      frag("b2", 300, 40),
    ])
    const out = reorderByColumns(lines, pageWidth)
    expect(lineText(out)).toEqual(["Heading spans both columns", "a1", "a2", "b1", "b2"])
  })

  it("does not split indented paragraphs into columns", () => {
    const lines = buildLines([
      frag("Normal text", 20, 0),
      frag("  indented line", 60, 20),
      frag("another line", 20, 40),
      frag("more text", 20, 60),
      frag("final line", 20, 80),
    ])
    const out = reorderByColumns(lines, pageWidth)
    expect(lineText(out)).toEqual(["Normal text", "  indented line", "another line", "more text", "final line"])
  })

  it("ignores tiny pages", () => {
    const lines = buildLines([frag("a", 0, 0), frag("b", 0, 20)])
    expect(reorderByColumns(lines, pageWidth)).toEqual(lines)
  })
})

describe("stripNoise", () => {
  const makePage = (pageNumber: number, pageHeight: number, lines: RawFragment[]): PageLines => ({
    pageNumber,
    pageHeight,
    lines: buildLines(lines),
  })

  it("strips bare page numbers in the edge band", () => {
    const pages = [
      makePage(1, 800, [frag("Body", 20, 400), frag("1", 400, 780)]),
      makePage(2, 800, [frag("Body 2", 20, 400), frag("2", 400, 780)]),
    ]
    const cleaned = stripNoise(pages)
    expect(lineText(cleaned[0].lines)).toEqual(["Body"])
    expect(lineText(cleaned[1].lines)).toEqual(["Body 2"])
  })

  it("strips sequential bare digits that read as a page-number run", () => {
    const pages = [
      makePage(1, 800, [frag("Body", 20, 400), frag("10", 400, 780)]),
      makePage(2, 800, [frag("Body 2", 20, 400), frag("11", 400, 780)]),
      makePage(3, 800, [frag("Body 3", 20, 400), frag("12", 400, 780)]),
    ]
    const cleaned = stripNoise(pages)
    expect(lineText(cleaned[0].lines)).toEqual(["Body"])
    expect(lineText(cleaned[1].lines)).toEqual(["Body 2"])
    expect(lineText(cleaned[2].lines)).toEqual(["Body 3"])
  })

  it("keeps a bare digit in the edge band when it appears on a single page", () => {
    const pages = [makePage(1, 800, [frag("Body", 20, 400), frag("42", 400, 780)])]
    const cleaned = stripNoise(pages)
    expect(lineText(cleaned[0].lines)).toEqual(["Body", "42"])
  })

  it("keeps non-sequential digits at the page edge (content, not page numbers)", () => {
    const pages = [
      makePage(1, 800, [frag("Body", 20, 400), frag("42", 400, 780)]),
      makePage(2, 800, [frag("Body 2", 20, 400), frag("7", 400, 780)]),
    ]
    const cleaned = stripNoise(pages)
    expect(lineText(cleaned[0].lines)).toEqual(["Body", "42"])
    expect(lineText(cleaned[1].lines)).toEqual(["Body 2", "7"])
  })

  it("does not strip page numbers in the middle of the page", () => {
    const pages = [makePage(1, 800, [frag("The number 42 is here", 20, 400), frag("7", 400, 600)])]
    const cleaned = stripNoise(pages)
    expect(cleaned[0].lines).toHaveLength(2)
  })

  it("strips running headers repeated across pages", () => {
    const pages = [
      makePage(1, 800, [frag("Chapter One", 200, 20), frag("Body", 20, 400)]),
      makePage(2, 800, [frag("Chapter One", 200, 20), frag("More body", 20, 400)]),
    ]
    const cleaned = stripNoise(pages)
    expect(lineText(cleaned[0].lines)).toEqual(["Body"])
    expect(lineText(cleaned[1].lines)).toEqual(["More body"])
  })

  it("keeps repeated lines that are not in the edge band", () => {
    const pages = [
      makePage(1, 800, [frag("Same line", 20, 400)]),
      makePage(2, 800, [frag("Same line", 20, 400)]),
    ]
    const cleaned = stripNoise(pages)
    expect(cleaned[0].lines).toHaveLength(1)
    expect(cleaned[1].lines).toHaveLength(1)
  })

  it("keeps edge lines that appear on only one page", () => {
    const pages = [
      makePage(1, 800, [frag("Once only", 20, 20), frag("Body", 20, 400)]),
      makePage(2, 800, [frag("Body 2", 20, 400)]),
    ]
    const cleaned = stripNoise(pages)
    expect(lineText(cleaned[0].lines)).toEqual(["Once only", "Body"])
  })

  it("returns the same page objects when there is nothing to strip", () => {
    const pages = [makePage(1, 800, [frag("Body", 20, 400)])]
    expect(stripNoise(pages)).toEqual(pages)
  })
})
