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
const budgetEnv = {
  shellGzipBytes: Number(process.env.SHELL_GZIP_BUDGET_KIB ?? 250) * 1024,
  // 1012: the app updater's corner control and its status hook (the rest of it loads on demand).
  // 1014: Find drawn with CSS highlights and the lingering block-handle hover (CI measured 1012.7).
  // 1018: Find across accents, captions and math, link safety, F6 regions, footnote relabelling on paste and the page
  // view's repeated table header rows (Office paste, RTF, copy-out and picture storing load on demand).
  // 1020: the caret kept through outside writes, per-turn Undo by text patch and the long-command card (CI measured 1018.3).
  // 1022: Undo that steps over outside writes, Escape then Tab, front matter on paste (CI measures about 1.4 KiB over local).
  // 1026: the continuous view and its switch, and the shared-link page (/s/<id>), which loads with the editor's chunk
  // so the editor is not split into more pieces (Share's popover and account code load on demand).
  editorGzipBytes: Number(process.env.EDITOR_GZIP_BUDGET_KIB ?? 1026) * 1024,
  globalCssGzipBytes: Number(process.env.GLOBAL_CSS_GZIP_BUDGET_KIB ?? 75) * 1024,
}
const report = buildReport({ stats, packageJson, globalCssBytes, budgets: budgetEnv })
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
