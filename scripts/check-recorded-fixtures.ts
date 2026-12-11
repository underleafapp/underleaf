// The Rust drawings in crates/underleaf-render are checked byte for byte against JSON recorded
// from the TypeScript drawings by crates/underleaf-render/tests/gen-*.ts. If a TypeScript drawing
// changes and its JSON is not re-recorded, the Rust tests keep passing against stale output and
// the editor and the PDF drift. Runs under Bun, like the generators, so the numbers match exactly.
//   bun scripts/check-recorded-fixtures.ts
import { readFileSync } from "node:fs"
import { join } from "node:path"

const TESTS = join(import.meta.dir, "../crates/underleaf-render/tests")
let stale = 0
for (const name of ["terminals", "charts", "plots", "drawings"]) {
  const { cases } = await import(join(TESTS, `gen-${name}.ts`))
  const now = JSON.stringify({ cases })
  if (now !== readFileSync(join(TESTS, `${name}.json`), "utf8")) {
    console.error(`${name}.json is stale: re-record with bun crates/underleaf-render/tests/gen-${name}.ts`)
    stale++
  }
}
if (stale) process.exit(1)
console.log("Recorded figure fixtures match the TypeScript drawings.")
