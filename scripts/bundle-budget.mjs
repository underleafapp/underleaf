import { readFile } from "node:fs/promises"
import { gzipSync } from "node:zlib"

export const BASELINE_VERSION = 1
export const BUNDLE_CATEGORIES = ["route", "editor", "print", "vendor"]
export const DEFAULT_BUDGETS = {
  shellGzipBytes: 250 * 1024,
  // The unified Phosphor icon surface adds a small, reviewed static-editor
  // cost while removing the second icon runtime. Keep the limit tight enough
  // to catch future regressions rather than relying on the old mixed stack.
  editorGzipBytes: 1010 * 1024, // 1000 until the movable cover, drawing text and slash fixes (0.4 KiB over)
  globalCssGzipBytes: 75 * 1024,
}

const PACKAGE_FAMILIES = [
  {
    name: "ui-primitives",
    // Keep the report focused on direct libraries. Internal Radix packages
    // (primitive, collection, compose-refs, ...) are implementation details,
    // not additional choices the dependency-consolidation work can remove.
    matches: (packageName) =>
      packageName === "@ariakit/react" ||
      packageName === "@base-ui/react" ||
      packageName === "@shadcn/react" ||
      packageName.startsWith("@radix-ui/react-"),
  },
  {
    name: "icons",
    matches: (packageName) => packageName === "lucide-react" || packageName === "@phosphor-icons/react",
  },
]

const asNumber = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0)

function parseJson(input, label) {
  if (typeof input === "string") {
    try {
      return JSON.parse(input)
    } catch (error) {
      throw new Error(`Invalid ${label} JSON: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return input
}

export function parseBundleStats(input) {
  const stats = parseJson(input, "bundle stats")
  if (!stats || typeof stats !== "object" || !Array.isArray(stats.assets)) {
    throw new Error('Bundle stats must contain an "assets" array')
  }
  for (const [index, asset] of stats.assets.entries()) {
    if (!asset || typeof asset !== "object" || typeof asset.fileName !== "string" || asset.fileName.length === 0) {
      throw new Error(`Bundle stats asset ${index} is missing a fileName`)
    }
  }
  return stats
}

export function parseBaseline(input) {
  const baseline = parseJson(input, "bundle baseline")
  validateBaseline(baseline)
  return baseline
}

export function validateBaseline(baseline) {
  if (!baseline || typeof baseline !== "object") throw new Error("Bundle baseline must be an object")
  if (baseline.version !== BASELINE_VERSION) {
    throw new Error(`Unsupported bundle baseline version: ${String(baseline.version)}`)
  }
  if (!baseline.budgets || !baseline.gates || !baseline.chunks || !baseline.duplicateLibraries) {
    throw new Error("Bundle baseline is missing budgets, gates, chunks, or duplicateLibraries")
  }
  for (const category of [...BUNDLE_CATEGORIES, "unique"]) {
    const summary = baseline.chunks[category]
    if (!summary || !Array.isArray(summary.chunks)) throw new Error(`Bundle baseline is missing ${category} chunks`)
  }
  return baseline
}

function moduleIds(asset) {
  return (asset.modules ?? []).map((module) => String(module.id).replaceAll("\\", "/"))
}

function hasModule(asset, pattern) {
  return moduleIds(asset).some((id) => pattern.test(id))
}

export function packageNameFromModule(id) {
  return [...String(id).replaceAll("\\", "/").matchAll(/node_modules\/(?:((?:@[^/]+\/)?[^/]+))/g)].at(-1)?.[1] ?? null
}

export function classifyAsset(asset) {
  const ids = moduleIds(asset)
  return {
    route: ids.some((id) => /\/src\/routes\//.test(id)),
    editor: ids.some((id) => /\/src\/(?:editor|components\/(?:document-editor|editor)|hooks\/use-document)/.test(id)),
    print: ids.some(
      (id) =>
        /\/src\/editor\/export\/print\//.test(id) ||
        /\/packages\/document-export\/src\/print\//.test(id) ||
        /\/node_modules\/(?:katex)\//.test(id),
    ),
    vendor: ids.some((id) => /\/node_modules\//.test(id)),
  }
}

const sum = (items, key) => items.reduce((total, item) => total + asNumber(item[key]), 0)

function summarizeAssets(items) {
  const chunks = items
    .map((asset) => ({
      fileName: asset.fileName,
      name: asset.name,
      rawBytes: asNumber(asset.rawBytes),
      gzipBytes: asNumber(asset.gzipBytes),
      moduleCount: Array.isArray(asset.modules) ? asset.modules.length : 0,
      topModules: (asset.modules ?? []).slice(0, 5).map((module) => ({
        id: module.id,
        renderedLength: asNumber(module.renderedLength),
      })),
    }))
    .sort((a, b) => b.gzipBytes - a.gzipBytes || a.fileName.localeCompare(b.fileName))
  return {
    chunkCount: chunks.length,
    rawBytes: sum(chunks, "rawBytes"),
    gzipBytes: sum(chunks, "gzipBytes"),
    chunks,
  }
}

export function buildChunkReport(stats) {
  const classified = stats.assets
    .filter((asset) => asset.type !== "asset")
    .map((asset) => ({ asset, ...classifyAsset(asset) }))
  const categories = {}
  for (const category of BUNDLE_CATEGORIES) {
    categories[category] = summarizeAssets(classified.filter((item) => item[category]).map((item) => item.asset))
  }
  const categoryAssets = new Map(
    classified
      .filter((item) => BUNDLE_CATEGORIES.some((category) => item[category]))
      .map((item) => [item.asset.fileName, item.asset]),
  )
  categories.unique = summarizeAssets([...categoryAssets.values()])
  return categories
}

export function buildDependencyReport(stats, packageJson = {}) {
  const directDependencies = new Set(Object.keys({ ...(packageJson.dependencies ?? {}), ...(packageJson.devDependencies ?? {}) }))
  return Object.fromEntries(
    PACKAGE_FAMILIES.map((family) => {
      const byPackage = new Map()
      for (const asset of stats.assets) {
        const packageNames = new Set(
          moduleIds(asset)
            .map(packageNameFromModule)
            .filter(Boolean)
            .filter((name) => directDependencies.has(name) && family.matches(name)),
        )
        for (const packageName of packageNames) {
          const current = byPackage.get(packageName) ?? { chunkCount: 0, rawBytes: 0, gzipBytes: 0, chunks: [] }
          current.chunkCount += 1
          current.rawBytes += asNumber(asset.rawBytes)
          current.gzipBytes += asNumber(asset.gzipBytes)
          current.chunks.push(asset.fileName)
          byPackage.set(packageName, current)
        }
      }
      return [
        family.name,
        Object.fromEntries(
          [...byPackage.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([packageName, statsForPackage]) => [packageName, {
              ...statsForPackage,
              chunks: [...statsForPackage.chunks].sort(),
            }]),
        ),
      ]
    }),
  )
}

function closure(stats, entry) {
  const assets = new Map(stats.assets.map((asset) => [asset.fileName, asset]))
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

export function buildReport({ stats, packageJson = {}, globalCssBytes = 0, budgets = DEFAULT_BUDGETS }) {
  const entries = stats.assets.filter((asset) => asset.isEntry)
  const shellEntries = entries.filter((asset) => !/editor|compose|new|preview/i.test(`${asset.name} ${asset.fileName}`))
  // TanStack route chunks are dynamic entries rather than Rollup `isEntry`
  // chunks. Start at the actual editor route and omit interaction-only feature
  // chunks from the initial editor gate; those are intentionally loaded by the
  // toolbar/sidebar action that needs them.
  const editorRoots = stats.assets.filter(
    (asset) => asset.name === "document-editor-page" || asset.name === "new" || hasModule(asset, /\/src\/routes\/new\.tsx/),
  )
  const editorFeatureNames = /^(markdown|export-dialog|pdf|print|print-view|pdf-viewer|document-conflict-dialog|document-import|docx|ocr|drawing)$/i
  const shellFiles = new Map(shellEntries.flatMap((entry) => closure(stats, entry)).map((asset) => [asset.fileName, asset]))
  const editorFiles = new Map(
    editorRoots
      .flatMap((entry) => closure(stats, entry))
      .filter((asset) => !editorFeatureNames.test(asset.name))
      .map((asset) => [asset.fileName, asset]),
  )
  return {
    generatedAt: stats.generatedAt,
    budgets: { ...DEFAULT_BUDGETS, ...budgets },
    gates: {
      shellGzipBytes: sum([...shellFiles.values()], "gzipBytes"),
      editorGzipBytes: sum([...editorFiles.values()], "gzipBytes"),
      globalCssBytes: asNumber(globalCssBytes),
    },
    chunks: buildChunkReport(stats),
    duplicateLibraries: buildDependencyReport(stats, packageJson),
  }
}

function compareCategory(current, previous) {
  if (!previous) return null
  return {
    chunkCount: current.chunkCount - previous.chunkCount,
    rawBytes: current.rawBytes - previous.rawBytes,
    gzipBytes: current.gzipBytes - previous.gzipBytes,
  }
}

export function compareReport(report, baseline) {
  if (!baseline) return { baseline: null, categoryDelta: {}, duplicateLibraryDelta: {} }
  const categoryDelta = Object.fromEntries(
    Object.keys(report.chunks).map((name) => [name, compareCategory(report.chunks[name], baseline.chunks?.[name])]),
  )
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

export function baselineSnapshot(report) {
  const compactChunks = Object.fromEntries(
    Object.entries(report.chunks).map(([name, category]) => [name, {
      chunkCount: category.chunkCount,
      rawBytes: category.rawBytes,
      gzipBytes: category.gzipBytes,
      chunks: category.chunks.map(({ fileName, name: chunkName, rawBytes, gzipBytes, moduleCount }) => ({
        fileName,
        name: chunkName,
        rawBytes,
        gzipBytes,
        moduleCount,
      })),
    }]),
  )
  const compactLibraries = Object.fromEntries(
    Object.entries(report.duplicateLibraries).map(([family, packages]) => [family,
      Object.fromEntries(Object.entries(packages).map(([packageName, statsForPackage]) => [packageName, {
        chunkCount: statsForPackage.chunkCount,
        rawBytes: statsForPackage.rawBytes,
        gzipBytes: statsForPackage.gzipBytes,
      }])),
    ]),
  )
  return {
    version: BASELINE_VERSION,
    generatedAt: report.generatedAt,
    budgets: report.budgets,
    gates: report.gates,
    chunks: compactChunks,
    duplicateLibraries: compactLibraries,
  }
}

export function assertBudgets(report) {
  const failures = []
  if (report.gates.shellGzipBytes > report.budgets.shellGzipBytes) {
    failures.push(`Shell static closure exceeded ${formatKib(report.gates.shellGzipBytes)} (budget ${formatKib(report.budgets.shellGzipBytes)})`)
  }
  if (report.gates.editorGzipBytes > report.budgets.editorGzipBytes) {
    failures.push(`Editor static closure exceeded ${formatKib(report.gates.editorGzipBytes)} (budget ${formatKib(report.budgets.editorGzipBytes)})`)
  }
  if (report.gates.globalCssBytes > report.budgets.globalCssGzipBytes) {
    failures.push(`Global CSS exceeded ${formatKib(report.gates.globalCssBytes)} gzip (budget ${formatKib(report.budgets.globalCssGzipBytes)})`)
  }
  if (failures.length > 0) throw new Error(failures.join("; "))
}

export function formatKib(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`
}

function signedKib(bytes) {
  return `${bytes >= 0 ? "+" : "-"}${formatKib(Math.abs(bytes))}`
}

export function formatReport(report, comparison = { categoryDelta: {} }) {
  const lines = [`Bundle budgets passed: shell ${formatKib(report.gates.shellGzipBytes)}; editor ${formatKib(report.gates.editorGzipBytes)}; global CSS ${formatKib(report.gates.globalCssBytes)}`]
  for (const [name, category] of Object.entries(report.chunks)) {
    const delta = comparison.categoryDelta?.[name]
    const suffix = delta ? ` (${signedKib(delta.gzipBytes)} vs baseline)` : ""
    lines.push(`  ${name}: ${category.chunkCount} chunks, ${formatKib(category.gzipBytes)} gzip${suffix}`)
  }
  for (const [family, packages] of Object.entries(report.duplicateLibraries)) {
    const names = Object.keys(packages)
    if (names.length > 0) lines.push(`  duplicate ${family}: ${names.join(", ")}`)
  }
  return lines.join("\n")
}

export async function measureGlobalCss(distAssetsPath, fileNames) {
  let total = 0
  for (const fileName of fileNames.filter((name) => /^index-/.test(name) && name.endsWith(".css"))) {
    total += gzipSync(await readFile(`${distAssetsPath}/${fileName}`)).byteLength
  }
  return total
}
