import { describe, expect, it } from "vitest"
import { runningSections } from "./running-sections"

describe("runningSections", () => {
  it("shows the first section starting on a page, else the one carried from before", () => {
    const headings = [{ id: "a", text: "Intro" }, { id: "b", text: "Method" }, { id: "c", text: "Results" }]
    const pages = new Map([["a", 1], ["b", 1], ["c", 3]])
    expect(runningSections(headings, pages, 4)).toEqual(["Intro", "Method", "Results", "Results"])
    expect(runningSections([], pages, 2)).toEqual([undefined, undefined])
  })
})
