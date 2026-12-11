import { describe, expect, it } from "vitest"
import { CaretMap } from "@/features/typst/typst-carets"
import { elementText, idsBetween, toCaretPoint, toSlatePoint, wordAt } from "./typst-caret-points"

const children = [
  { id: "p1", type: "p", children: [{ text: "Plain " }, { text: "bold", bold: true }, { text: " end" }] },
  { id: "t", type: "table", children: [{ id: "r", type: "tr", children: [{ id: "c", type: "td", children: [{ id: "cp", type: "p", children: [{ text: "cell" }] }] }] }] },
  { id: "p2", type: "p", children: [{ text: "x" }, { type: "inline_equation", children: [{ text: "" }] }, { text: "y" }] },
]
const line = { page: 1, top: 0, baseline: 8, bottom: 10, stops: [[0, 0]] as Array<[number, number]> }
const map = new CaretMap([[["p1", [line]], ["cp", [line]], ["p2", [line]]]])

describe("caret points", () => {
  it("maps a leaf offset to an offset in the element's whole text and back", () => {
    expect(toCaretPoint(children, map, { path: [0, 1], offset: 2 })).toEqual({ id: "p1", offset: 8 })
    expect(toSlatePoint(children, { id: "p1", offset: 8 })).toEqual({ path: [0, 1], offset: 2 })
    // At a seam between leaves the earlier leaf keeps the caret.
    expect(toSlatePoint(children, { id: "p1", offset: 6 })).toEqual({ path: [0, 0], offset: 6 })
    expect(toSlatePoint(children, { id: "p1", offset: 99 })).toEqual({ path: [0, 2], offset: 4 })
  })

  it("uses the innermost element the engine knows", () => {
    expect(toCaretPoint(children, map, { path: [1, 0, 0, 0, 0], offset: 3 })).toEqual({ id: "cp", offset: 3 })
  })

  it("keeps the caret out of inline voids", () => {
    const isVoid = (path: number[]) => path.join() === "2,1"
    expect(toSlatePoint(children, { id: "p2", offset: 1 }, isVoid)).toEqual({ path: [2, 0], offset: 1 })
    expect(toSlatePoint(children, { id: "p2", offset: 2 }, isVoid)).toEqual({ path: [2, 2], offset: 1 })
  })

  it("lists the elements a range runs through", () => {
    expect(idsBetween(children, map, [0, 1], [2, 0])).toEqual(["p1", "cp", "p2"])
    expect(idsBetween(children, map, [1, 0, 0, 0, 0], [1, 0, 0, 0, 0])).toEqual(["cp"])
  })

  it("selects words", () => {
    expect(wordAt("Plain bold end", 7)).toEqual([6, 10])
    expect(wordAt("Plain bold end", 10)).toEqual([6, 10])
    expect(elementText(children, "p1")).toBe("Plain bold end")
  })
})
