import { describe, expect, it } from "vitest"

import { mergeDrafts, sameDraft, type DraftState } from "./merge-drafts"

const block = (id: string, text: string) => ({ type: "p", id, children: [{ text }] })
const draft = (title: string, ...blocks: [string, string][]): DraftState => ({ title, publishing: {}, variables: [], content: blocks.map(([id, text]) => block(id, text)) as DraftState["content"] })
const words = (state: DraftState) => state.content.map((node) => (node as unknown as { children: { text: string }[] }).children[0]!.text)

const base = draft("T", ["a", "one"], ["b", "two"], ["c", "three"])

describe("one draft open in two tabs", () => {
  it("keeps what each tab wrote", () => {
    const merged = mergeDrafts(base, draft("T", ["a", "one!"], ["b", "two"], ["new", "mine"], ["c", "three"]), draft("Named", ["a", "one"], ["b", "two"], ["c", "three!"], ["d", "theirs"]))
    expect(merged.title).toBe("Named")
    expect(words(merged)).toEqual(["one!", "two", "mine", "three!", "theirs"])
  })

  it("merges independent settings on the same theme and honors a theme switch", () => {
    const mine: DraftState = { ...base, publishing: { style: { headingStyle: "bar" } } }
    const theirs: DraftState = { ...base, publishing: { style: { spacing: "airy" } } }
    expect(mergeDrafts(base, mine, theirs).publishing).toEqual({ style: { headingStyle: "bar", spacing: "airy" } })
    expect(mergeDrafts(base, mine, { ...theirs, publishing: { theme: "memo" } }).publishing).toEqual({ theme: "memo" })
  })

  it("keeps a reset token and a concurrent style edit in either tab", () => {
    const styled: DraftState = { ...base, publishing: { style: { headingStyle: "bar" } } }
    const spaced: DraftState = { ...base, publishing: { style: { headingStyle: "bar", spacing: "airy" } } }
    expect(mergeDrafts(styled, base, spaced).publishing).toEqual({ style: { spacing: "airy" } })
    expect(mergeDrafts(styled, spaced, base).publishing).toEqual({ style: { spacing: "airy" } })
  })

  it("takes a deletion unless the other tab wrote in that block", () => {
    expect(words(mergeDrafts(base, draft("T", ["a", "one"], ["c", "three"]), draft("T", ["a", "one"], ["b", "two"], ["c", "changed"])))).toEqual(["one", "changed"])
    expect(words(mergeDrafts(base, draft("T", ["a", "one"], ["c", "three!"]), draft("T", ["a", "one"], ["b", "kept"], ["c", "three"])))).toEqual(["one", "kept", "three!"])
    expect(words(mergeDrafts(base, draft("T", ["a", "one"], ["b", "kept"], ["c", "three"]), draft("T", ["a", "one!"], ["c", "three"])))).toEqual(["one!", "kept", "three"])
  })

  it("keeps this tab's words in a block both changed", () => {
    expect(words(mergeDrafts(base, draft("T", ["a", "mine"], ["b", "two"], ["c", "three"]), draft("T", ["a", "theirs"], ["b", "two"], ["c", "three"])))).toEqual(["mine", "two", "three"])
  })

  it("keeps blocks moved in either tab while the other one writes", () => {
    const moved = draft("T", ["b", "two"], ["a", "one"], ["c", "three"])
    const wrote = draft("T", ["a", "one"], ["b", "two"], ["new", "added"], ["c", "three!"])
    expect(words(mergeDrafts(base, moved, wrote))).toEqual(["two", "added", "one", "three!"])
    expect(words(mergeDrafts(base, wrote, moved))).toEqual(["two", "added", "one", "three!"])
    expect(words(mergeDrafts(base, moved, draft("T", ["a", "one"], ["c", "three!"])))).toEqual(["one", "three!"])
  })

  it("keeps both when two new tabs started a draft each", () => {
    const merged = mergeDrafts(draft("U", ["x", ""]), draft("U", ["x", "from here"]), draft("U", ["y", "from there"]))
    expect(words(merged).sort()).toEqual(["from here", "from there"])
  })

  it("knows a draft that did not change", () => {
    expect(sameDraft(base, structuredClone(base))).toBe(true)
    expect(sameDraft(base, { ...base, title: "Other" })).toBe(false)
  })
})
