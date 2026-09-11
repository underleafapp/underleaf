import { readFile, readdir, writeFile } from "node:fs/promises"
import { gzipSync } from "node:zlib"

const BASELINE_PATH = "scripts/bundle-budget-baseline.json"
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

const sum = (items, key) => items.reduce((total, item) => total + (Number(item[key]) || 0), 0)
const moduleIds = (asset) => (asset.modules ?? []).map((module) => String(module.id).replaceAll("\\", "/"))
const hasModule = (asset, pattern) => moduleIds(asset).some((id) => pattern.test(id))
const packageNameFromModule = (id) => [...id.matchAll(/node_modules\/(?:((?:@[^/]+\/)?[^/]+))/g)].at(-1)?.[1] ?? null

function classifyAsset(asset) {
  const ids = moduleIds(asset)
  return {
    route: ids.some((id) => /\/src\/routes\//.test(id)),
    editor: ids.some((id) => /\/src\/(?:editor|components\/(?:document-editor|editor)|hooks\/use-document)/.test(id)),
    typst: ids.some((id) => /\/src\/editor\/export\/typst\//.test(id) || /\/node_modules\/[^/]*typst/i.test(id)),
    vendor: ids.some((id) => /\/node_modules\//.test(id)),
  }
}

function summarizeAssets(items) {
  const chunks = items
    .map((asset) => ({
      fileName: asset.fileName,
      name: asset.name,
      rawBytes: asset.rawBytes,
      gzipBytes: asset.gzipBytes,
      moduleCount: asset.modules?.length ?? 0,
      topModules: (asset.modules ?? []).slice(0, 5).map((module) => ({ id: module.id, renderedLength: module.renderedLength })),
    }))
    .sort((a, b) => b.gzipBytes - a.gzipBytes)
  return { chunkCount: chunks.length, rawBytes: sum(chunks, "rawBytes"), gzipBytes: sum(chunks, "gzipBytes"), chunks }
}

function buildChunkReport() {
  const classified = stats.assets
    .filter((asset) => asset.type !== "asset")
    .map((asset) => ({ asset, ...classifyAsset(asset) }))
  const categories = {}
  for (const category of ["route", "editor", "typst", "vendor"]) {
    categories[category] = summarizeAssets(classified.filter((item) => item[category]).map((item) => item.asset))
  }
  const categoryAssets = new Set(classified.filter((item) => item.route || item.editor || item.typst || item.vendor).map((item) => item.asset))
  categories.unique = summarizeAssets([...categoryAssets])
  return categories
}

const PACKAGE_FAMILIES = [
  {
    name: "ui-primitives",
    // Keep the report focused on direct libraries. Internal Radix packages
    // (primitive, collection, compose-refs, ...) are implementation details,
    // not additional choices the dependency-consolidation work can remove.
    matches: (packageName) => packageName === "@ariakit/react" || packageName === "@base-ui/react" || packageName === "@shadcn/react" || packageName.startsWith("@radix-ui/react-"),
  },
  {
    name: "icons",
    matches: (packageName) => packageName === "lucide-react" || packageName === "@phosphor-icons/react",
  },
]

async function buildDependencyReport() {
  const packageJson = JSON.parse(await readFile("package.json", "utf8"))
  const directDependencies = new Set(Object.keys({ ...packageJson.dependencies, ...packageJson.devDependencies }))
  return Object.fromEntries(PACKAGE_FAMILIES.map((family) => {
    const byPackage = new Map()
    for (const asset of stats.assets) {
      for (const packageName of new Set(moduleIds(asset).map(packageNameFromModule).filter(Boolean).filter((name) => directDependencies.has(name) && family.matches(name)))) {
        const current = byPackage.get(packageName) ?? { chunkCount: 0, rawBytes: 0, gzipBytes: 0, chunks: [] }
        current.chunkCount += 1
        current.rawBytes += asset.rawBytes ?? 0
        current.gzipBytes += asset.gzipBytes ?? 0
        current.chunks.push(asset.fileName)
        byPackage.set(packageName, current)
      }
    }
    return [family.name, Object.fromEntries([...byPackage.entries()].sort(([a], [b]) => a.localeCompare(b)))]
  }))
}

const chunks = buildChunkReport()
const dependencies = await buildDependencyReport()
const shellBudget = Number(process.env.SHELL_GZIP_BUDGET_KIB ?? 250) * 1024
const editorBudget = Number(process.env.EDITOR_GZIP_BUDGET_KIB ?? 700) * 1024
const entries = stats.assets.filter((asset) => asset.isEntry)
const shellEntries = entries.filter((asset) => !/editor|compose|new|preview/i.test(`${asset.name} ${asset.fileName}`))
// TanStack route chunks are dynamic entries rather than Rollup `isEntry`
// chunks. Start at the actual editor route and omit interaction-only feature
// chunks from the initial editor gate; those are intentionally loaded by the
// toolbar/sidebar action that needs them.
const editorRoots = stats.assets.filter((asset) => asset.name === "document-editor-page" || asset.name === "new" || hasModule(asset, /\/src\/routes\/new\.tsx/))
const editorFeatureNames = /^(markdown|export-dialog|pdf|typst|compile|pdf-viewer|chat-sidebar|document-conflict-dialog|document-import|docx|ocr|drawing)$/i
const shellFiles = new Map(shellEntries.flatMap(closure).map((asset) => [asset.fileName, asset]))
const editorFiles = new Map(editorRoots.flatMap(closure).filter((asset) => !editorFeatureNames.test(asset.name)).map((asset) => [asset.fileName, asset]))
const shellGzipBytes = sum([...shellFiles.values()], "gzipBytes")
const editorGzipBytes = sum([...editorFiles.values()], "gzipBytes")
const cssFiles = (await readdir("dist/assets")).filter((fileName) => fileName.endsWith(".css"))
let globalCssBytes = 0
for (const fileName of cssFiles.filter((name) => /^index-/.test(name))) globalCssBytes += gzipSync(await readFile(`dist/assets/${fileName}`)).byteLength
const globalCssBudget = Number(process.env.GLOBAL_CSS_GZIP_BUDGET_KIB ?? 75) * 1024

const report = {
  generatedAt: stats.generatedAt,
  budgets: { shellGzipBytes: shellBudget, editorGzipBytes: editorBudget, globalCssGzipBytes: globalCssBudget },
  gates: { shellGzipBytes, editorGzipBytes, globalCssBytes },
  chunks,
  duplicateLibraries: dependencies,
}

const kib = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`
const signedKib = (bytes) => `${bytes >= 0 ? "+" : "-"}${kib(Math.abs(bytes))}`

async function readBaseline() {
  try {
    return JSON.parse(await readFile(BASELINE_PATH, "utf8"))
  } catch {
    return null
  }
}

function compareCategory(current, previous) {
  if (!previous) return null
  return { chunkCount: current.chunkCount - previous.chunkCount, rawBytes: current.rawBytes - previous.rawBytes, gzipBytes: current.gzipBytes - previous.gzipBytes }
}

function compareReport(baseline) {
  if (!baseline) return { baseline: null, categoryDelta: {}, duplicateLibraryDelta: {} }
  const categoryDelta = Object.fromEntries(Object.keys(report.chunks).map((name) => [name, compareCategory(report.chunks[name], baseline.chunks?.[name])]))
  const duplicateLibraryDelta = {}
  for (const [family, packages] of Object.entries(report.duplicateLibraries)) {
    duplicateLibraryDelta[family] = {}
    for (const [packageName, current] of Object.entries(packages)) {
      const previous = baseline.duplicateLibraries?.[family]?.[packageName]
      duplicateLibraryDelta[family][packageName] = previous
        ? compareCategory(current, previous)
        : { chunkCount: current.chunkCount, rawBytes: current.rawBytes, gzipBytes: current.gzipBytes }
    }
  }
  return { baseline: baseline.generatedAt ?? "checked-in baseline", categoryDelta, duplicateLibraryDelta }
}

function baselineSnapshot() {
  const compactChunks = Object.fromEntries(Object.entries(report.chunks).map(([name, category]) => [name, {
    chunkCount: category.chunkCount,
    rawBytes: category.rawBytes,
    gzipBytes: category.gzipBytes,
    chunks: category.chunks.map(({ fileName, name: chunkName, rawBytes, gzipBytes, moduleCount }) => ({ fileName, name: chunkName, rawBytes, gzipBytes, moduleCount })),
  }]))
  const compactLibraries = Object.fromEntries(Object.entries(report.duplicateLibraries).map(([family, packages]) => [family,
    Object.fromEntries(Object.entries(packages).map(([packageName, stats]) => [packageName, {
      chunkCount: stats.chunkCount,
      rawBytes: stats.rawBytes,
      gzipBytes: stats.gzipBytes,
    }])),
  ]))
  return { version: 1, generatedAt: report.generatedAt, budgets: report.budgets, gates: report.gates, chunks: compactChunks, duplicateLibraries: compactLibraries }
}

function printReport(comparison, asJson) {
  if (asJson) {
    console.log(JSON.stringify({ report, comparison }, null, 2))
    return
  }
  console.log(`Bundle budgets passed: shell ${kib(shellGzipBytes)}; editor ${kib(editorGzipBytes)}; global CSS ${kib(globalCssBytes)}`)
  for (const [name, category] of Object.entries(chunks)) {
    const delta = comparison.categoryDelta?.[name]
    const suffix = delta ? ` (${signedKib(delta.gzipBytes)} vs baseline)` : ""
    console.log(`  ${name}: ${category.chunkCount} chunks, ${kib(category.gzipBytes)} gzip${suffix}`)
  }
  for (const [family, packages] of Object.entries(dependencies)) {
    const names = Object.keys(packages)
    if (names.length > 0) console.log(`  duplicate ${family}: ${names.join(", ")}`)
  }
}

if (shellGzipBytes > shellBudget) throw new Error(`Shell static closure exceeded ${kib(shellGzipBytes)} (budget ${kib(shellBudget)})`)
if (editorGzipBytes > editorBudget) throw new Error(`Editor static closure exceeded ${kib(editorGzipBytes)} (budget ${kib(editorBudget)})`)
if (globalCssBytes > globalCssBudget) throw new Error(`Global CSS exceeded ${kib(globalCssBytes)} gzip (budget ${kib(globalCssBudget)})`)

const baseline = await readBaseline()
const comparison = compareReport(baseline)
if (process.argv.includes("--update-baseline")) {
  await writeFile(BASELINE_PATH, `${JSON.stringify(baselineSnapshot(), null, 2)}\n`)
  if (!process.argv.includes("--json")) console.log(`Wrote bundle baseline: ${BASELINE_PATH}`)
}
printReport(comparison, process.argv.includes("--json"))
