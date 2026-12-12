import { expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { normalizeTerminalData } from "./terminal-svg"

// The Rust port of the terminal drawing is only checked on the cases recorded by
// crates/underleaf-render/tests/gen-terminals.ts, so every setting the drawing reads needs a
// recorded case that changes it. (`bun scripts/check-recorded-fixtures.ts` checks the JSON is fresh.)
const recorded = JSON.parse(readFileSync(join(import.meta.dirname, "../../../crates/underleaf-render/tests/terminals.json"), "utf8")).cases as { node: unknown }[]

it("the recorded terminal cases exercise every terminal setting", () => {
  const defaults = normalizeTerminalData({}) as unknown as Record<string, unknown>
  const untested = Object.keys(defaults).filter((key) =>
    !recorded.some(({ node }) => typeof node === "object" && node !== null
      && (normalizeTerminalData(node as Record<string, unknown>) as unknown as Record<string, unknown>)[key] !== defaults[key]))
  expect(untested, "add a case to crates/underleaf-render/tests/gen-terminals.ts that sets each of these").toEqual([])
})
