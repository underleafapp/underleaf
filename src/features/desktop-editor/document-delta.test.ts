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

    const first = tracker.compute({ content: [a, b, c], title: "Draft", publishing: pub, variables: vars })
    expect(first.reset).toBe(true)
    expect(first.order).toEqual(["a", "b", "c"])
    expect(first.updated).toHaveLength(3)

    // Edit only block b; a and c keep exact reference identity.
    const bEdited = p("b", "beta edited")
    const second = tracker.compute({ content: [a, bEdited, c], title: "Draft", publishing: pub, variables: vars })
    expect(second.reset).toBeUndefined()
    expect(second.order).toBeUndefined()
    expect(second.title).toBeUndefined()
    expect(second.publishing).toBeUndefined()
    expect(second.updated).toEqual([{ index: 1, node: bEdited }])

    // Insert a block before b: c keeps reference identity and is NOT resent!
    const inserted = p("x", "new")
    const third = tracker.compute({ content: [a, inserted, bEdited, c], title: "Draft", publishing: pub, variables: vars })
    expect(third.order).toEqual(["a", "x", "b", "c"])
    expect(third.updated).toEqual([{ index: 1, node: inserted }])
  })
})
