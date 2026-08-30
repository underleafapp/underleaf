import { readdir, readFile } from "node:fs/promises"
import { gzipSync } from "node:zlib"

const stats = JSON.parse(await readFile("dist/bundle-stats.json", "utf8"))
const assets = new Map(stats.assets.map((asset) => [asset.fileName, asset]))
const closure = (entry) => {
  const seen = new Set()
  const visit = (fileName) => {
    if (seen.has(fileName)) return
    seen.add(fileName)
    const asset = assets.get(fileName)
    for (const imported of asset?.imports ?? []) visit(imported)
  }
  visit(entry.fileName)
  return [...seen].map((fileName) => assets.get(fileName)).filter(Boolean)
}

const shellBudget = Number(process.env.SHELL_GZIP_BUDGET_KIB ?? 250) * 1024
const editorBudget = Number(process.env.EDITOR_GZIP_BUDGET_KIB ?? 700) * 1024
const entries = stats.assets.filter((asset) => asset.isEntry)
const shellEntries = entries.filter((asset) => !/editor|compose|new|preview/i.test(`${asset.name} ${asset.fileName}`))
// TanStack route chunks are dynamic entries rather than Rollup `isEntry`
// chunks. Start at the actual editor route and omit interaction-only feature
// chunks from the initial editor gate; those are intentionally loaded by the
// toolbar/sidebar action that needs them.
const editorRoots = stats.assets.filter((asset) => asset.name === "document-editor-page")
const shellFiles = new Map(shellEntries.flatMap(closure).map((asset) => [asset.fileName, asset]))
const editorFeatureNames = /^(markdown|export-dialog|pdf|typst|compile|pdf-viewer|chat-sidebar|document-conflict-dialog|document-import|docx|ocr|drawing)$/i
const editorFiles = new Map(editorRoots.flatMap(closure).filter((asset) => !editorFeatureNames.test(asset.name)).map((asset) => [asset.fileName, asset]))
const shellGzipBytes = [...shellFiles.values()].reduce((sum, asset) => sum + asset.gzipBytes, 0)
const editorGzipBytes = [...editorFiles.values()].reduce((sum, asset) => sum + asset.gzipBytes, 0)
const cssFiles = (await readdir("dist/assets")).filter((fileName) => fileName.endsWith(".css"))
let globalCssBytes = 0
for (const fileName of cssFiles.filter((name) => /^index-/.test(name))) {
  globalCssBytes += gzipSync(await readFile(`dist/assets/${fileName}`)).byteLength
}
const globalCssBudget = Number(process.env.GLOBAL_CSS_GZIP_BUDGET_KIB ?? 75) * 1024

if (shellGzipBytes > shellBudget) throw new Error(`Shell static closure exceeded ${(shellGzipBytes / 1024).toFixed(1)} KiB (budget ${shellBudget / 1024} KiB)`)
if (editorGzipBytes > editorBudget) throw new Error(`Editor static closure exceeded ${(editorGzipBytes / 1024).toFixed(1)} KiB (budget ${editorBudget / 1024} KiB)`)
if (globalCssBytes > globalCssBudget) throw new Error(`Global CSS exceeded ${(globalCssBytes / 1024).toFixed(1)} KiB gzip (budget ${globalCssBudget / 1024} KiB)`)

console.log(`Bundle budgets passed: shell ${(shellGzipBytes / 1024).toFixed(1)} KiB; editor ${(editorGzipBytes / 1024).toFixed(1)} KiB; global CSS ${(globalCssBytes / 1024).toFixed(1)} KiB`)
