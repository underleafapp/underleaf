import { expect, it } from "vitest"
import { relocateRemoteSelection } from "./remote-selection"

it("anchors a selection to stable nodes after insertion and clamps shortened text", () => {
  const before = [{ id: "p", type: "p", children: [{ text: "abcdef" }] }]
  const after = [{ id: "new", type: "p", children: [{ text: "Before" }] }, { id: "p", type: "p", children: [{ text: "abc" }] }]
  expect(relocateRemoteSelection(before, after, { anchor: { path: [0, 0], offset: 5 }, focus: { path: [0, 0], offset: 6 } })).toEqual({ anchor: { path: [1, 0], offset: 3 }, focus: { path: [1, 0], offset: 3 } })
})
it("does not move a removed selection into unrelated text", () => {
  const before = [{ id: "old", children: [{ text: "old" }] }]
  const after = [{ id: "new", children: [{ text: "new" }] }]
  expect(relocateRemoteSelection(before, after, { anchor: { path: [0, 0], offset: 1 }, focus: { path: [0, 0], offset: 2 } })).toBeNull()
})
