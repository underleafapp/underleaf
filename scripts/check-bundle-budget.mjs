import { readFile, readdir, writeFile } from "node:fs/promises"
import {
  baselineSnapshot,
  buildReport,
  compareReport,
  assertBudgets,
  formatReport,
  parseBaseline,
  parseBundleStats,
  measureGlobalCss,
} from "./bundle-budget.mjs"

const BASELINE_PATH = "scripts/bundle-budget-baseline.json"
const stats = parseBundleStats(await readFile("dist/bundle-stats.json", "utf8"))
const packageJson = JSON.parse(await readFile("package.json", "utf8"))
const cssFileNames = await readdir("dist/assets")
const globalCssBytes = await measureGlobalCss("dist/assets", cssFileNames)
const report = buildReport({ stats, packageJson, globalCssBytes })
assertBudgets(report)

let baseline = null
try {
  baseline = parseBaseline(await readFile(BASELINE_PATH, "utf8"))
} catch (error) {
  if (error?.code !== "ENOENT") throw error
}
const comparison = compareReport(report, baseline)

if (process.argv.includes("--update-baseline")) {
  await writeFile(BASELINE_PATH, `${JSON.stringify(baselineSnapshot(report), null, 2)}\n`)
  if (!process.argv.includes("--json")) console.log(`Wrote bundle baseline: ${BASELINE_PATH}`)
}

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ report, comparison }, null, 2))
} else {
  console.log(formatReport(report, comparison))
}
