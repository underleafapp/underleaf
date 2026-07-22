import { computeChanges, deepEqual } from "./src/lib/diff-utils"
import { createDefaultBlocks } from "./src/lib/template-registry"

const oldBlocks = createDefaultBlocks("blank")
const newBlocks = createDefaultBlocks("blank")
newBlocks[0].data = { ...newBlocks[0].data, content: "test" }

console.log(computeChanges(oldBlocks, newBlocks))
