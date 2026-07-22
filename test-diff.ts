import { computeChanges } from "./src/lib/diff-utils";

const snap = [
  { id: "1", type: "section", name: "Intro", data: { content: "old" } }
];
const current = [
  { id: "1", type: "section", name: "Intro", data: { content: "new" } }
];
console.log(computeChanges(snap as any, current as any));
