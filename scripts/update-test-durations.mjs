// Runs every test tier once and records how long each file took, for the CI
// shard packing in scripts/vitest-shard-sequencer.mjs. Re-run it when test
// files are added or a file gets much slower; stale numbers only make the
// shards less even, never skip a test.
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const scratch = mkdtempSync(path.join(tmpdir(), "underleaf-durations-"))
const output = path.join(scratch, "results.json")
try {
  try {
    execFileSync("bunx", ["vitest", "run", "--config", "vitest.tiers.config.ts", "--reporter=json", `--outputFile=${output}`], { cwd: root, stdio: ["ignore", "ignore", "inherit"] })
  } catch {
    // Failing tests still have timings worth recording.
  }
  const results = JSON.parse(readFileSync(output, "utf8"))
  const files = {}
  for (const result of results.testResults) {
    const file = path.relative(root, result.name).split(path.sep).join("/")
    const tests = result.assertionResults.reduce((total, assertion) => total + (assertion.duration ?? 0), 0)
    const ms = Math.round(Math.max(result.endTime - result.startTime, tests))
    if (Number.isFinite(ms)) files[file] = ms
  }
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(path.join(root, "scripts/test-durations.json"), `${JSON.stringify({ files: sorted }, null, 2)}\n`)
  console.log(`Recorded ${Object.keys(sorted).length} test files.`)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
