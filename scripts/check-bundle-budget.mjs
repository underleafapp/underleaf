import { readFile, readdir } from "node:fs/promises"
import { gzipSync } from "node:zlib"
import { riskySelectors } from "./check-editor-selectors.mjs"

// Hard gzip size gates for the public shell, the initial editor closure
// (excluding interaction-only lazy chunks), and global CSS.
const BUDGETS = {
  shellGzipBytes: 250 * 1024,
  // The shared-link page (/s/<id>) loads with the editor's chunk so the editor
  // is not split into more pieces. CI measures about 1.4 KiB over a local build.
  editorGzipBytes: 1026 * 1024,
  globalCssGzipBytes: 75 * 1024,
}

const LAZY_EDITOR_FEATURES = /^(markdown|export-dialog|pdf|print|print-view|pdf-viewer|document-conflict-dialog|document-import|docx|ocr|drawing)$/i
const formatKib = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`
const sumGzip = (assets) => assets.reduce((total, asset) => total + (Number(asset.gzipBytes) || 0), 0)

function closure(byFile, roots) {
  const seen = new Set()
  const visit = (fileName) => {
    if (seen.has(fileName)) return
    seen.add(fileName)
    for (const imported of byFile.get(fileName)?.imports ?? []) visit(imported)
  }
  for (const root of roots) visit(root.fileName)
  return [...seen].map((fileName) => byFile.get(fileName)).filter(Boolean)
}

const stats = JSON.parse(await readFile("dist/bundle-stats.json", "utf8"))
const byFile = new Map(stats.assets.map((asset) => [asset.fileName, asset]))

const shellEntries = stats.assets.filter((asset) => asset.isEntry && !/editor|compose|preview/i.test(`${asset.name} ${asset.fileName}`))
const editorRoots = stats.assets.filter((asset) => asset.name === "document-editor-page")

const shellBytes = sumGzip(closure(byFile, shellEntries))
const editorBytes = sumGzip(closure(byFile, editorRoots).filter((asset) => !LAZY_EDITOR_FEATURES.test(asset.name)))

const cssFiles = (await readdir("dist/assets")).filter((name) => /^index-.*\.css$/.test(name))
const cssBytes = (await Promise.all(cssFiles.map(async (name) => {
  const css = await readFile(`dist/assets/${name}`, "utf8")
  const failures = riskySelectors(css)
  if (failures.length) throw new Error(`Expensive editor selectors in ${name}: ${failures.join(", ")}`)
  return gzipSync(css).byteLength
})))
  .reduce((total, bytes) => total + bytes, 0)

const checks = [
  ["Shell static closure", shellBytes, BUDGETS.shellGzipBytes],
  ["Editor static closure", editorBytes, BUDGETS.editorGzipBytes],
  ["Global CSS", cssBytes, BUDGETS.globalCssGzipBytes],
]
const failures = checks.filter(([, actual, limit]) => actual > limit)
if (failures.length > 0) {
  throw new Error(failures.map(([label, actual, limit]) => `${label} exceeded ${formatKib(actual)} (budget ${formatKib(limit)})`).join("; "))
}
console.log(`Bundle budgets passed: shell ${formatKib(shellBytes)}; editor ${formatKib(editorBytes)}; global CSS ${formatKib(cssBytes)}`)
