import { describe, it, expect } from "vitest"
import { buildLines, lineWidth, median, type RawFragment } from "./line-model"

function frag(over: Partial<RawFragment>): RawFragment {
  return { text: "x", x: 0, y: 0, width: 10, height: 12, bold: false, size: 12, ...over }
}

describe("median", () => {
  it("returns 0 for an empty array", () => {
    expect(median([])).toBe(0)
  })

  it("returns the middle value for odd-length arrays", () => {
    expect(median([1, 3, 5])).toBe(3)
    expect(median([5, 1, 3])).toBe(3)
  })

  it("returns the average of two middle values for even-length arrays", () => {
    expect(median([1, 2, 3, 4])).toBe(2.5)
  })

  it("returns the single element for a one-element array", () => {
    expect(median([42])).toBe(42)
  })

  it("does not mutate the input array", () => {
    const arr = [3, 1, 2]
    median(arr)
    expect(arr).toEqual([3, 1, 2])
  })
})

describe("buildLines", () => {
  it("returns an empty array for no fragments", () => {
    expect(buildLines([])).toEqual([])
  })

  it("creates a single line from one fragment", () => {
    const lines = buildLines([frag({ text: "Hello", x: 0, y: 100 })])
    expect(lines.length).toBe(1)
    expect(lines[0].text).toBe("Hello")
    expect(lines[0].y).toBe(100)
  })

  it("groups fragments on the same baseline into one line", () => {
    const lines = buildLines([
      frag({ text: "Hello", x: 0, y: 100, width: 30 }),
      frag({ text: "World", x: 35, y: 100, width: 30 }),
    ])
    expect(lines.length).toBe(1)
    expect(lines[0].text).toBe("Hello World")
  })

  it("joins fragments without a space when x-gap is small", () => {
    const lines = buildLines([
      frag({ text: "Hel", x: 0, y: 100, width: 10 }),
      frag({ text: "lo", x: 10, y: 100, width: 10 }),
    ])
    expect(lines[0].text).toBe("Hello")
  })

  it("separates fragments on different baselines into different lines", () => {
    const lines = buildLines([
      frag({ text: "Line1", x: 0, y: 100 }),
      frag({ text: "Line2", x: 0, y: 120 }),
    ])
    expect(lines.length).toBe(2)
    expect(lines[0].text).toBe("Line1")
    expect(lines[1].text).toBe("Line2")
  })

  it("sorts lines by y position then x", () => {
    const lines = buildLines([
      frag({ text: "B", x: 50, y: 120 }),
      frag({ text: "A", x: 0, y: 100 }),
      frag({ text: "C", x: 0, y: 120 }),
    ])
    expect(lines.map((l) => l.text)).toEqual(["A", "C", "B"])
  })

  it("updates minX and maxX as fragments join a line", () => {
    const lines = buildLines([
      frag({ text: "A", x: 10, y: 100, width: 5 }),
      frag({ text: "B", x: 50, y: 100, width: 5 }),
      frag({ text: "C", x: 30, y: 100, width: 5 }),
    ])
    expect(lines[0].minX).toBe(10)
    expect(lines[0].maxX).toBe(55)
  })

  it("marks a line bold when any fragment is bold", () => {
    const lines = buildLines([
      frag({ text: "A", x: 0, y: 100, bold: false }),
      frag({ text: "B", x: 20, y: 100, bold: true }),
    ])
    expect(lines[0].bold).toBe(true)
  })

  it("tracks the maximum fragment size on the line", () => {
    const lines = buildLines([
      frag({ text: "A", x: 0, y: 100, size: 12 }),
      frag({ text: "B", x: 20, y: 100, size: 16 }),
    ])
    expect(lines[0].size).toBe(16)
  })

  it("allows superscripts to join their parent line", () => {
    const lines = buildLines([
      frag({ text: "x", x: 0, y: 100, height: 12, size: 12, width: 8 }),
      frag({ text: "2", x: 8, y: 90, height: 8, size: 8, width: 6 }),
    ])
    expect(lines.length).toBe(1)
  })

  it("keeps side-by-side columns as separate lines", () => {
    const lines = buildLines([
      frag({ text: "Left", x: 0, y: 100, width: 30 }),
      frag({ text: "Right", x: 300, y: 100, width: 30 }),
    ])
    expect(lines.length).toBe(2)
  })

  it("preserves hasEOL flag when any fragment has it", () => {
    const lines = buildLines([
      frag({ text: "A", x: 0, y: 100, hasEOL: false }),
      frag({ text: "B", x: 20, y: 100, hasEOL: true }),
    ])
    expect(lines[0].hasEOL).toBe(true)
  })

  it("detects dominant text direction", () => {
    const lines = buildLines([
      frag({ text: "hello", x: 0, y: 100, dir: "rtl" }),
      frag({ text: "world", x: 50, y: 100, dir: "rtl" }),
    ])
    expect(lines[0].direction).toBe("rtl")
  })
})

describe("lineWidth", () => {
  it("returns maxX - minX", () => {
    const lines = buildLines([frag({ text: "A", x: 10, y: 100, width: 40 })])
    expect(lineWidth(lines[0])).toBe(40)
  })

  it("returns 0 for a zero-width line", () => {
    const lines = buildLines([frag({ text: "A", x: 10, y: 100, width: 0 })])
    expect(lineWidth(lines[0])).toBe(0)
  })
})

describe("buildLines — edge cases", () => {
  it("groups three fragments on the same baseline into one line", () => {
    const lines = buildLines([
      frag({ text: "A", x: 0, y: 100, width: 10 }),
      frag({ text: "B", x: 15, y: 100, width: 10 }),
      frag({ text: "C", x: 30, y: 100, width: 10 }),
    ])
    expect(lines.length).toBe(1)
    expect(lines[0].text).toBe("A B C")
  })

  it("treats a large x-gap as a new line", () => {
    const lines = buildLines([
      frag({ text: "A", x: 0, y: 100, width: 10 }),
      frag({ text: "B", x: 500, y: 100, width: 10 }),
    ])
    expect(lines.length).toBe(2)
  })

  it("keeps two columns separate even when baselines align", () => {
    const lines = buildLines([
      frag({ text: "L1", x: 0, y: 100, width: 20 }),
      frag({ text: "R1", x: 400, y: 100, width: 20 }),
      frag({ text: "L2", x: 0, y: 120, width: 20 }),
      frag({ text: "R2", x: 400, y: 120, width: 20 }),
    ])
    expect(lines.length).toBe(4)
  })

  it("joins fragments whose edges touch exactly", () => {
    const lines = buildLines([
      frag({ text: "Hel", x: 0, y: 100, width: 15 }),
      frag({ text: "lo", x: 15, y: 100, width: 10 }),
    ])
    expect(lines.length).toBe(1)
    expect(lines[0].text).toBe("Hello")
  })

  it("allows a subscript to join its parent line", () => {
    const lines = buildLines([
      frag({ text: "x", x: 0, y: 100, height: 12, size: 12, width: 8 }),
      frag({ text: "2", x: 8, y: 108, height: 8, size: 8, width: 6 }),
    ])
    expect(lines.length).toBe(1)
  })

  it("separates two ordinary lines with a heading-size gap", () => {
    const lines = buildLines([
      frag({ text: "Big", x: 0, y: 100, height: 24, size: 24, width: 20 }),
      frag({ text: "small", x: 0, y: 130, height: 12, size: 12, width: 20 }),
    ])
    expect(lines.length).toBe(2)
  })

  it("sorts lines top-to-bottom then left-to-right", () => {
    const lines = buildLines([
      frag({ text: "B", x: 20, y: 120 }),
      frag({ text: "A", x: 0, y: 100 }),
      frag({ text: "D", x: 20, y: 140 }),
      frag({ text: "C", x: 0, y: 140 }),
    ])
    expect(lines.map((l) => l.text)).toEqual(["A", "C", "B", "D"])
  })

  it("sets bold when only the first fragment is bold", () => {
    const lines = buildLines([
      frag({ text: "A", x: 0, y: 100, bold: true }),
      frag({ text: "B", x: 20, y: 100, bold: false }),
    ])
    expect(lines[0].bold).toBe(true)
  })

  it("preserves the hasEOL flag from the last fragment", () => {
    const lines = buildLines([
      frag({ text: "A", x: 0, y: 100, hasEOL: false }),
      frag({ text: "B", x: 20, y: 100, hasEOL: false }),
      frag({ text: "C", x: 40, y: 100, hasEOL: true }),
    ])
    expect(lines[0].hasEOL).toBe(true)
  })

  it("reports undefined direction when no fragments specify one", () => {
    const lines = buildLines([frag({ text: "A", x: 0, y: 100 })])
    expect(lines[0].direction).toBeUndefined()
  })

  it("tracks minX/maxX across a wide line", () => {
    const lines = buildLines([
      frag({ text: "A", x: 50, y: 100, width: 5 }),
      frag({ text: "B", x: 0, y: 100, width: 5 }),
      frag({ text: "C", x: 200, y: 100, width: 5 }),
    ])
    expect(lines[0].minX).toBe(0)
    expect(lines[0].maxX).toBe(205)
  })
})
