import { computeChanges, deepEqual } from "./src/lib/diff-utils";

const oldData = {
  content: "Hello",
  style: { bold: true }
};
const newData = {
  content: "Hello",
  style: { bold: true }
};

console.log(deepEqual(oldData, newData)); // Should be true

const newData2 = {
  content: "Hello",
  style: { bold: false }
};

console.log(deepEqual(oldData, newData2)); // Should be false
