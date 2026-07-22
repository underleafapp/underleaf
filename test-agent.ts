import { computeChanges, deepEqual } from "./src/lib/diff-utils"

const snap = [
  { id: "1", type: "section", data: { heading: "Old", content: "old" } }
]
const curr = [
  { id: "1", type: "section", data: { heading: "New", content: "new" } }
]
console.log(computeChanges(snap, curr))
