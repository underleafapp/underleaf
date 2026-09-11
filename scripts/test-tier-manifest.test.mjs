import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { classifyTestPath, TEST_TIERS } from "./test-tier-manifest.mjs"

describe("test tier manifest", () => {
  it("keeps the six supported tier names stable", () => {
    assert.deepEqual(TEST_TIERS, ["unit", "contract", "adversarial", "pipeline", "electron", "integration"])
  })

  it("uses the most specific classification for special suites", () => {
    assert.equal(classifyTestPath("src/editor/document/concurrency.adversarial.test.ts"), "adversarial")
    assert.equal(classifyTestPath("src/lib/integration/ref-labels-wasm.test.ts"), "integration")
    assert.equal(classifyTestPath("src/components/editor-diff-integration.test.tsx"), "integration")
    assert.equal(classifyTestPath("src/editor/export/typst/serialize.test.ts"), "pipeline")
    assert.equal(classifyTestPath("functions/api/schema-contract.test.ts"), "contract")
    assert.equal(classifyTestPath("src/contracts/document/schema.contract.test.ts"), "contract")
    assert.equal(classifyTestPath("electron/ipc.test.ts"), "electron")
    assert.equal(classifyTestPath("src/lib/fonts.test.ts"), "unit")
  })
})
