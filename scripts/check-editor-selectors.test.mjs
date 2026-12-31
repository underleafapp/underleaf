import test from "node:test"
import assert from "node:assert/strict"
import { riskySelectors } from "./check-editor-selectors.mjs"

test("flags expensive sibling targets in generated CSS", () => {
  for (const selector of ["h2 + *", ".row~:has(input)", 'p + :is([class*="item"])', ".prose :where(hr + *)"]) {
    assert.equal(riskySelectors(`${selector}{color:red}`).length, 1, selector)
  }
  assert.deepEqual(riskySelectors('p + * > .wrapper, .list:has(button), button [class*="size-"], a + span { color:red }'), [])
})
