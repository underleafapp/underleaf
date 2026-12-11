import { describe, expect, it } from "vitest"
import { DeltaTracker } from "./document-delta"

const p = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })

describe("DeltaTracker", () => {
  it("emits a full reset initially and minimal per-block patches afterwards", () => {
    const tracker = new DeltaTracker()
    const a = p("a", "alpha")
    const b = p("b", "beta")
    const c = p("c", "gamma")
    const pub = { paperSize: "a4" }
    const vars: unknown[] = []

    const first = tracker.compute(
      { content: [a, b, c], title: "Draft", publishing: pub, variables: vars },
      { documentPath: "/tmp/doc.underleaf" },
    )
    expect(first.delta.reset).toBe(true)
    expect(first.delta.order).toEqual(["a", "b", "c"])
    expect(first.delta.updated).toHaveLength(3)
    expect(first.delta.documentPath).toBe("/tmp/doc.underleaf")

    // Edit only block b; a and c keep exact reference identity.
    const bEdited = p("b", "beta edited")
    const second = tracker.compute(
      { content: [a, bEdited, c], title: "Draft", publishing: pub, variables: vars },
      { documentPath: "/tmp/doc.underleaf" },
    )
    expect(second.delta.reset).toBeUndefined()
    expect(second.delta.order).toBeUndefined()
    expect(second.delta.title).toBeUndefined()
    expect(second.delta.publishing).toBeUndefined()
    expect(second.delta.documentPath).toBeUndefined()
    expect(second.delta.updated).toEqual([{ index: 1, node: bEdited }])

    // Insert a block before b: c keeps reference identity and is NOT resent!
    const inserted = p("x", "new")
    const third = tracker.compute(
      { content: [a, inserted, bEdited, c], title: "Draft", publishing: pub, variables: vars },
      { documentPath: "/tmp/doc.underleaf" },
    )
    expect(third.delta.order).toEqual(["a", "x", "b", "c"])
    expect(third.delta.updated).toEqual([{ index: 1, node: inserted }])
  })
})
