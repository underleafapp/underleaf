import { describe, expect, it } from "vitest"
import { compareVersion, describeChanges } from "./version-diff"

const p = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })

describe("compareVersion", () => {
  it("counts edited, brought back and removed blocks", () => {
    const changes = compareVersion([p("a", "old"), p("b", "same"), p("c", "gone")], [p("a", "new"), p("b", "same"), p("d", "added")])
    expect(changes).toEqual({ edited: 1, broughtBack: 1, removed: 1 })
    expect(describeChanges(changes)).toBe("Restoring this version: 1 block changed back, 1 block brought back, 1 block removed.")
  })

  it("says nothing when the content matches", () => {
    expect(describeChanges(compareVersion([p("a", "x")], [p("a", "x")]))).toBeNull()
  })
})
