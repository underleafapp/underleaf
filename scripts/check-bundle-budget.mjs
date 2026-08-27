import { readFile } from "node:fs/promises"

const stats = JSON.parse(await readFile("dist/bundle-stats.json", "utf8"))
const entries = stats.assets.filter((asset) => asset.isEntry)
const shellBudget = Number(process.env.SHELL_GZIP_BUDGET_KIB ?? 200) * 1024
const editorBudget = Number(process.env.EDITOR_GZIP_BUDGET_KIB ?? 900) * 1024

const shellEntries = entries.filter((asset) => !/editor|compose|new/i.test(`${asset.name} ${asset.fileName}`))
const editorEntries = stats.assets.filter((asset) => /document-editor-page|pdf-live-preview|export-dialog|static-editor-kit|sortable-block/i.test(`${asset.name} ${asset.fileName}`))
const largestShell = shellEntries.sort((a, b) => b.gzipBytes - a.gzipBytes)[0]
const editorGzipBytes = editorEntries.reduce((sum, asset) => sum + asset.gzipBytes, 0)

if (largestShell && largestShell.gzipBytes > shellBudget) {
  throw new Error(`Shell gzip budget exceeded: ${largestShell.fileName} is ${(largestShell.gzipBytes / 1024).toFixed(1)} KiB (budget ${shellBudget / 1024} KiB)`)
}
if (editorGzipBytes > editorBudget) {
  throw new Error(`Editor gzip budget exceeded: grouped editor chunks total ${(editorGzipBytes / 1024).toFixed(1)} KiB (budget ${editorBudget / 1024} KiB)`)
}

console.log(`Bundle budgets passed: shell ${((largestShell?.gzipBytes ?? 0) / 1024).toFixed(1)} KiB; editor group ${(editorGzipBytes / 1024).toFixed(1)} KiB`)
