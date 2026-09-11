import { describe, expect, it } from "vitest"
import { getDiffNavigationTarget, reduceDiffNavigation } from "./navigation"

describe("diff navigation", () => {
  it("wraps in both directions", () => {
    expect(reduceDiffNavigation({ activeIndex: 0 }, { type: "previous", count: 3 })).toEqual({ activeIndex: 2 })
    expect(reduceDiffNavigation({ activeIndex: 2 }, { type: "next", count: 3 })).toEqual({ activeIndex: 0 })
  })

  it("resets safely when the change list shrinks or disappears", () => {
    expect(reduceDiffNavigation({ activeIndex: 4 }, { type: "reset", count: 2 })).toEqual({ activeIndex: 0 })
    expect(reduceDiffNavigation({ activeIndex: 4 }, { type: "reset", count: 0 })).toEqual({ activeIndex: 0 })
  })

  it("resolves the active change without mutating the collection", () => {
    const changes = [{ id: "a" }, { id: "b" }] as never[]
    expect(getDiffNavigationTarget(changes, { activeIndex: 1 })?.id).toBe("b")
    expect(getDiffNavigationTarget([], { activeIndex: 1 })).toBeUndefined()
  })
})
