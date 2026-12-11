import { buildTestInventory, TEST_TIERS } from "./test-tier-manifest.mjs"

const inventory = await buildTestInventory()
const assigned = TEST_TIERS.reduce((total, tier) => total + inventory.byTier[tier].length, 0)

if (inventory.unclassified.length > 0 || assigned !== inventory.files.length) {
  console.error("Test tier inventory is incomplete.")
  if (inventory.unclassified.length > 0) {
    console.error("Unclassified test files:")
    for (const file of inventory.unclassified) console.error(`  - ${file}`)
    console.error("Tests live under src/ or packages/. Name a file by its tier: *.contract.test.ts, *.adversarial.test.ts,")
    console.error("*-integration.test.ts (or an integration/ folder); pipeline files go in PIPELINE_FILES in scripts/test-tier-manifest.mjs.")
  }
  process.exitCode = 1
} else {
  console.log(`Test tier inventory: ${inventory.files.length} files across ${TEST_TIERS.length} tiers.`)
}

for (const tier of TEST_TIERS) {
  console.log(`  ${tier}: ${inventory.byTier[tier].length} files`)
}
