import { describe, expect, it } from "vitest"
import { buildLines, type RawFragment } from "./line-model"
import { findTableRowGroups, groupRows, rowGroupCells } from "./table-rows"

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

function tableRows(): RawFragment[] {
  return [
    frag("Name", 20, 0),
    frag("Age", 100, 0),
    frag("Alice", 20, 16),
    frag("30", 100, 16),
    frag("Bob", 20, 32),
    frag("42", 100, 32),
  ]
}

describe("groupRows", () => {
  it("groups lines sharing a baseline", () => {
    const groups = groupRows(buildLines(tableRows()))
    expect(groups).toHaveLength(3)
    expect(groups.map((g) => g.lines.map((l) => l.text))).toEqual([
      ["Name", "Age"],
      ["Alice", "30"],
      ["Bob", "42"],
    ])
  })
})

describe("findTableRowGroups", () => {
  it("returns the row groups of a 3-row table", () => {
    const groups = groupRows(buildLines(tableRows()))
    const tables = findTableRowGroups(groups)
    expect(tables).toHaveLength(3)
    // Reference identity: the returned groups are the input objects.
    expect(tables[0]).toBe(groups[0])
    expect(tables[2]).toBe(groups[2])
  })

  it("requires at least 3 rows", () => {
    const groups = groupRows(buildLines(tableRows().slice(0, 4)))
    expect(findTableRowGroups(groups)).toEqual([])
  })

  it("finds two separate table runs", () => {
    const lines = buildLines([
      ...tableRows(),
      frag("prose between tables", 20, 48),
      frag("Col1", 20, 64),
      frag("Col2", 100, 64),
      frag("a", 20, 80),
      frag("b", 100, 80),
      frag("c", 20, 96),
      frag("d", 100, 96),
    ])
    const groups = groupRows(lines)
    const tables = findTableRowGroups(groups)
    expect(tables).toHaveLength(6)
    expect(tables[0].lines[0].text).toBe("Name")
    expect(tables[5].lines.map((l) => l.text)).toEqual(["c", "d"])
  })

  it("does not treat single-column runs as tables", () => {
    const lines = buildLines([
      frag("line one", 20, 0),
      frag("line two", 20, 16),
      frag("line three", 20, 32),
    ])
    expect(findTableRowGroups(groupRows(lines))).toEqual([])
  })
})

describe("rowGroupCells", () => {
  it("splits fragments into cells by shared column starts", () => {
    const groups = groupRows(buildLines(tableRows()))
    const columns = [20, 100]
    expect(rowGroupCells(groups[0], columns)).toEqual(["Name", "Age"])
    expect(rowGroupCells(groups[1], columns)).toEqual(["Alice", "30"])
  })

  it("clamps fragments before the first column into the first cell", () => {
    const lines = buildLines([frag("lead", 5, 0), frag("a", 20, 0), frag("b", 100, 0)])
    const groups = groupRows(lines)
    expect(rowGroupCells(groups[0], [20, 100])).toEqual(["lead a", "b"])
  })
})