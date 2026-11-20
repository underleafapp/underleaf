import { mkdir, readFile, writeFile, readdir } from "node:fs/promises"
import path from "node:path"

const ROOT = process.cwd()
const BASELINE_PATH = path.join(ROOT, "scripts/architecture-baseline.json")
const DEFAULT_MAX_LINES = 500
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"])
const IMPORT_RE = /\b(?:import|export)\s+(type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g

const APPROVED_BROWSER_TRANSPORT_FILES = new Set([
  // Typed API transport and its domain adapters.
  "src/lib/api-client.ts",
  "src/lib/api-url.ts",
  "src/lib/draft-api-client.ts",
  "src/lib/ocr-request.ts",
  "src/lib/upload-service.ts",
  "src/features/inline-ai/inline-ai-service.ts",
  "src/features/agent-access/client.ts",
  // These fetch external assets, rather than application API endpoints.
  "src/editor/export/markdown.ts",
  "src/editor/export/markdown-assets.ts",
  "src/editor/export/media/media-fetch.ts",
])

const APPROVED_SERVER_STORAGE_ADAPTERS = (file) => (
  file.startsWith("functions/api/utils/")
  || /\/repository\.ts$/.test(file)
  || /\/service\.ts$/.test(file)
  || file === "functions/api/routes/route.ts"
)

function isAgentSource(file) {
  return file.startsWith("functions/api/agent/")
}

function isMigrationSource(file) {
  return file.includes("/migrations/")
    || file.includes("/migration/")
    || /\/migrate[-.]/.test(file)
}

function isNonProductionSource(file) {
  return file === "src/routeTree.gen.ts"
    || /(?:^|\/)(?:test|tests|__tests__|__fixtures__)(?:\/|$)/.test(file)
    || /(?:^|[-_.])(?:test|spec|harness)(?:[-_.]|$)/i.test(path.basename(file))
}

// Source-level policies close the most common glue regressions: adding a
// second icon runtime, reaching across the renderer/native boundary with a
// stringly command, bypassing the typed browser transport, and plumbing
// Cloudflare bindings through route code. Existing, reviewed exceptions are
// checked in alongside the architecture baseline and cannot silently grow.
// The ratchet policies also record a per-file count. That keeps the baseline
// readable and makes harmless line movement safe while still failing any
// increase in legacy glue until the file is migrated.
// Design-system guard (docs/design-system.md): app UI takes colors and type
// sizes from the tokens in src/index.css. Marketing pages, vendored kits and
// the miniature page thumbnails are drawn deliberately off the scale.
const DESIGN_EXEMPT = /^src\/(?:vendor|components\/landing|components\/kibo-ui|features\/legal)\/|^src\/routes\/(?:index|terms|privacy|blog[\w.$-]*)\.tsx$|^src\/components\/(?:page-preview|pricing-section|testimonial|fluid-gradient-text|dot-grid-spotlight|legal-page-layout)\.tsx$|^src\/components\/ui\/cta-section\.tsx$/
function isDesignGuarded(file) {
  return file.startsWith("src/") && file.endsWith(".tsx") && !DESIGN_EXEMPT.test(file)
}

const SOURCE_POLICY_RULES = [
  {
    name: "design-raw-palette-color",
    pattern: /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|decoration|shadow|caret|accent)-(?:neutral|zinc|gray|slate|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g,
    ratchet: "count",
    files: isDesignGuarded,
  },
  {
    // Buttons, fields, tabs and chips share one shape (rounded-md); round is for switches, swatches and avatars.
    name: "design-pill-control",
    pattern: /<(?:Button|button|Input|input|DropdownMenuTrigger|SheetTrigger|TabsTrigger|SelectTrigger|Link)\b[^\n]*?\brounded-full\b/g,
    ratchet: "count",
    files: isDesignGuarded,
  },
  {
    name: "design-arbitrary-font-size",
    pattern: /\btext-\[\d+(?:\.\d+)?(?:px|rem|em)\]/g,
    ratchet: "count",
    files: isDesignGuarded,
  },
  {
    name: "renderer-generic-ipc",
    pattern: /(?<![.\w])(?:invoke|on)\s*\(\s*["']/g,
    files: (file) => file.startsWith("src/"),
  },
  {
    name: "legacy-lucide-import",
    pattern: /from\s+["']lucide-react["']/g,
    files: (file) => file.startsWith("src/"),
  },
  {
    name: "browser-raw-fetch",
    pattern: /(?<![.\w])(?:globalThis\.)?fetch\s*\(/g,
    ratchet: "count",
    files: (file) => file.startsWith("src/")
      && !APPROVED_BROWSER_TRANSPORT_FILES.has(file)
      && !isAgentSource(file),
  },
  {
    name: "browser-get-api-url",
    pattern: /\bgetApiUrl\s*\(/g,
    ratchet: "count",
    files: (file) => file.startsWith("src/")
      && !APPROVED_BROWSER_TRANSPORT_FILES.has(file)
      && !isAgentSource(file),
  },
  {
    name: "server-direct-storage-binding",
    pattern: /\b(?:[A-Za-z_$][\w$]*\.)*env(?:\?\.(?:DB|DATA_BUCKET|AGENT_SESSIONS|RELEASES_BUCKET|RELEASES_DIST_BUCKET)\b|\.(?:DB|DATA_BUCKET|AGENT_SESSIONS|RELEASES_BUCKET|RELEASES_DIST_BUCKET)\b|\s*\[\s*["'](?:DB|DATA_BUCKET|AGENT_SESSIONS|RELEASES_BUCKET|RELEASES_DIST_BUCKET)["']\s*\])/g,
    ratchet: "count",
    files: (file) => file.startsWith("functions/")
      && !isAgentSource(file)
      && !isMigrationSource(file)
      && !APPROVED_SERVER_STORAGE_ADAPTERS(file),
  },
  {
    name: "server-destructured-storage-binding",
    pattern: /\b(?:const|let|var)\s*\{[^}\n]*\b(?:DB|DATA_BUCKET|AGENT_SESSIONS|RELEASES_BUCKET|RELEASES_DIST_BUCKET)\b[^}\n]*\}\s*=\s*(?:[A-Za-z_$][\w$]*\.)*env\b/g,
    ratchet: "count",
    files: (file) => file.startsWith("functions/")
      && !isAgentSource(file)
      && !isMigrationSource(file)
      && !APPROVED_SERVER_STORAGE_ADAPTERS(file),
  },
]

// These are intentionally small, directional rules. They protect runtime
// boundaries without pretending that every src directory is a fully isolated
// package during the ongoing refactor.
export const FORBIDDEN_IMPORT_RULES = [
  { from: "packages/contracts", to: ["src", "functions", "packages/application-core", "packages/document-core", "packages/document-export", "packages/runtime-node", "packages/cli", "packages/mcp-server"] },
  { from: "packages/document-core", to: ["src", "functions", "packages/application-core", "packages/document-export", "packages/runtime-node", "packages/cli", "packages/mcp-server"] },
  { from: "packages/application-core", to: ["src", "functions", "packages/document-export", "packages/runtime-node", "packages/cli", "packages/mcp-server"] },
  { from: "packages/document-export", to: ["src", "functions", "packages/application-core", "packages/runtime-node", "packages/cli", "packages/mcp-server"] },
  { from: "packages/runtime-node", to: ["src", "functions", "packages/cli", "packages/mcp-server"] },
  { from: "src", to: ["packages/runtime-node", "packages/cli", "packages/mcp-server"] },
  // Runtime-neutral contracts may depend on other contracts only; adapters
  // and UI are deliberately kept on the consuming side of this boundary.
  { from: "src/contracts", to: ["src/components", "src/routes", "src/hooks", "src/editor", "src/lib", "src/types", "functions"] },
  { from: "src/types", to: ["src/components", "src/routes", "src/hooks", "functions"] },
  { from: "src/lib", to: ["src/components", "src/routes", "src/hooks", "functions"] },
  { from: "src/editor", to: ["src/routes", "src/hooks", "functions"] },
  { from: "src/components", to: ["functions"] },
  { from: "src/routes", to: ["functions"] },
  { from: "functions", to: ["src/components", "src/routes", "src/hooks"] },
]

const PACKAGE_FAMILIES = [
  {
    name: "ui-primitives",
    matches: (name) => name === "@ariakit/react" || name === "@base-ui/react" || name === "@shadcn/react" || name.startsWith("@radix-ui/"),
  },
  {
    name: "icons",
    matches: (name) => name === "lucide-react" || name === "@phosphor-icons/react",
  },
]

export function relativePath(file) {
  return path.relative(ROOT, file).split(path.sep).join("/")
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      if (["node_modules", "dist", ".git", "coverage", "test", "tests", "__tests__", "__fixtures__"].includes(entry.name)) return []
      return walk(entryPath)
    }
    if (!entry.isFile() || !SOURCE_EXTENSIONS.has(path.extname(entry.name))) return []
    if (/\.(?:test|spec|adversarial|fragile)\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) return []
    if (/(?:^|[-_.])(?:test|spec|harness)(?:[-_.]|$)/i.test(entry.name)) return []
    if (entry.name === "routeTree.gen.ts" || entry.name.endsWith(".d.ts")) return []
    return [entryPath]
  }))
  return nested.flat()
}

export async function discoverProductionFiles(root = ROOT) {
  const files = (await Promise.all(["src", "functions", "packages"].map(async (dir) => {
    try { return await walk(path.join(root, dir)) }
    catch (error) { if (error.code === "ENOENT") return []; throw error }
  }))).flat()
  return files.sort()
}

function packageName(specifier) {
  if (specifier.startsWith("@")) return specifier.split("/").slice(0, 2).join("/")
  return specifier.split("/")[0]
}

export function extractImports(source) {
  const imports = []
  for (const match of source.matchAll(IMPORT_RE)) {
    imports.push({ specifier: match[2], typeOnly: Boolean(match[1]) })
  }
  return imports
}

function resolveImport(fromFile, specifier, files, workspaces) {
  let packageTarget
  const workspace = workspaces.get(packageName(specifier))
  if (workspace) {
    const subpath = `.${specifier.slice(workspace.name.length)}`
    let exported = workspace.exports[subpath]
    if (!exported) {
      for (const [key, value] of Object.entries(workspace.exports)) {
        if (!key.includes("*") || typeof value !== "string") continue
        const [prefix, suffix] = key.split("*")
        if (subpath.startsWith(prefix) && subpath.endsWith(suffix)) {
          exported = value.replace("*", subpath.slice(prefix.length, subpath.length - suffix.length))
          break
        }
      }
    }
    if (typeof exported === "string") packageTarget = path.resolve(workspace.directory, exported)
  }
  if (!specifier.startsWith(".") && !specifier.startsWith("@/") && !packageTarget) return null
  const candidate = packageTarget ?? (specifier.startsWith("@/")
    ? path.resolve(ROOT, "src", specifier.slice(2))
    : path.resolve(path.dirname(fromFile), specifier))
  const options = [
    candidate,
    ...[".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].map((ext) => `${candidate}${ext}`),
    ...["index.ts", "index.tsx", "index.js", "index.jsx", "index.mjs", "index.cjs"].map((file) => path.join(candidate, file)),
  ]
  return options.find((file) => files.has(file)) ?? null
}

function isPathWithin(file, prefix) {
  return file === prefix || file.startsWith(`${prefix}/`)
}

function canonicalCycle(nodes) {
  const candidates = nodes.map((_, index) => [...nodes.slice(index), ...nodes.slice(0, index)])
  return candidates.sort((a, b) => a.join("\u0000").localeCompare(b.join("\u0000")))[0]
}

function cycleKey(nodes) {
  return [...nodes].sort().join("\u0000")
}

export function findCycles(graph) {
  const state = new Map()
  const stack = []
  const stackPositions = new Map()
  const cycles = new Map()

  const visit = (node) => {
    state.set(node, "visiting")
    stackPositions.set(node, stack.length)
    stack.push(node)
    for (const dependency of graph.get(node) ?? []) {
      if (state.get(dependency) === "visiting") {
        const cycle = canonicalCycle(stack.slice(stackPositions.get(dependency)))
        cycles.set(cycleKey(cycle), cycle)
      } else if (!state.has(dependency)) {
        visit(dependency)
      }
    }
    stack.pop()
    stackPositions.delete(node)
    state.set(node, "visited")
  }

  for (const node of graph.keys()) if (!state.has(node)) visit(node)
  return [...cycles.values()].sort((a, b) => a.join("\u0000").localeCompare(b.join("\u0000")))
}

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"))
}

async function readPackageFamilies() {
  const packageJson = await readJson(path.join(ROOT, "package.json"))
  const dependencies = Object.keys({ ...packageJson.dependencies, ...packageJson.devDependencies })
  const sourceFiles = await discoverProductionFiles()
  const counts = new Map()
  for (const file of sourceFiles) {
    const source = await readFile(file, "utf8")
    for (const { specifier } of extractImports(source)) {
      const name = packageName(specifier)
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
  }
  return PACKAGE_FAMILIES.map((family) => {
    const packages = dependencies.filter(family.matches).sort()
    return {
      name: family.name,
      packages,
      importCounts: Object.fromEntries(packages.map((name) => [name, counts.get(name) ?? 0])),
    }
  })
}

/**
 * Preserve source offsets while blanking comments before policy matching.
 * Policies intentionally use small lexical patterns rather than a compiler
 * parser, so comments must not look like executable glue. String literals are
 * copied verbatim because the IPC policy needs to inspect channel literals.
 */
export function maskComments(source) {
  const chars = [...source]
  let state = "code"
  for (let index = 0; index < chars.length; index += 1) {
    const current = chars[index]
    const next = chars[index + 1]
    if (state === "line-comment") {
      if (current === "\n") state = "code"
      else chars[index] = " "
      continue
    }
    if (state === "block-comment") {
      if (current === "*" && next === "/") {
        chars[index] = " "
        chars[index + 1] = " "
        index += 1
        state = "code"
      } else if (current !== "\n" && current !== "\r") {
        chars[index] = " "
      }
      continue
    }
    if (state === "single-quote" || state === "double-quote" || state === "template") {
      if (current === "\\") {
        index += 1
      } else if ((state === "single-quote" && current === "'")
        || (state === "double-quote" && current === '"')
        || (state === "template" && current === "`")) {
        state = "code"
      }
      continue
    }
    if (current === "/" && next === "/") {
      chars[index] = " "
      chars[index + 1] = " "
      index += 1
      state = "line-comment"
    } else if (current === "/" && next === "*") {
      chars[index] = " "
      chars[index + 1] = " "
      index += 1
      state = "block-comment"
    } else if (current === "'") {
      state = "single-quote"
    } else if (current === '"') {
      state = "double-quote"
    } else if (current === "`") {
      state = "template"
    }
  }
  return chars.join("")
}

export function scanSourcePolicyViolations(file, source) {
  if (isNonProductionSource(file)) return []
  const maskedSource = maskComments(source)
  const violations = []
  for (const rule of SOURCE_POLICY_RULES) {
    if (!rule.files(file)) continue
    rule.pattern.lastIndex = 0
    for (const match of maskedSource.matchAll(rule.pattern)) {
      const line = maskedSource.slice(0, match.index ?? 0).split(/\r?\n/).length
      violations.push({ file, line, rule: rule.name })
    }
  }
  return violations.sort((a, b) => `${a.file}\u0000${a.line}\u0000${a.rule}`.localeCompare(`${b.file}\u0000${b.line}\u0000${b.rule}`))
}

export async function scanArchitecture() {
  const files = await discoverProductionFiles()
  const workspaces = new Map()
  for (const entry of await readdir(path.join(ROOT, "packages"), { withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return []
    throw error
  })) {
    if (!entry.isDirectory()) continue
    const directory = path.join(ROOT, "packages", entry.name)
    const manifest = await readJson(path.join(directory, "package.json"))
    workspaces.set(manifest.name, { ...manifest, directory, exports: manifest.exports ?? {} })
  }
  const fileSet = new Set(files)
  const graph = new Map()
  const moduleSizes = {}
  const forbiddenImports = []
  const sourcePolicyViolations = []
  const packageImportCounts = new Map()

  for (const file of files) {
    const source = await readFile(file, "utf8")
    const from = relativePath(file)
    moduleSizes[from] = source.split(/\r?\n/).length - 1
    sourcePolicyViolations.push(...scanSourcePolicyViolations(from, source))
    const localImports = []
    for (const { specifier, typeOnly } of extractImports(source)) {
      if (!specifier.startsWith(".") && !specifier.startsWith("@/")) {
        const name = packageName(specifier)
        packageImportCounts.set(name, (packageImportCounts.get(name) ?? 0) + 1)
      }
      const targetFile = resolveImport(file, specifier, fileSet, workspaces)
      if (!targetFile) continue
      const target = relativePath(targetFile)
      // Type-only edges do not create runtime initialization cycles. Keep
      // checking them against directional boundaries below, but omit them
      // from the cycle graph so the report highlights actionable cycles.
      if (!typeOnly) localImports.push(targetFile)
      for (const rule of FORBIDDEN_IMPORT_RULES) {
        if (isPathWithin(from, rule.from) && rule.to.some((prefix) => isPathWithin(target, prefix))) {
          forbiddenImports.push({ from, to: target, rule: `${rule.from} -> ${rule.to.join(" | ")}` })
        }
      }
    }
    graph.set(file, localImports)
  }

  const packageFamilies = await readPackageFamilies()
  for (const family of packageFamilies) {
    family.importCounts = Object.fromEntries(family.packages.map((name) => [name, packageImportCounts.get(name) ?? 0]))
  }
  return {
    moduleSizes,
    cycles: findCycles(graph).map((cycle) => cycle.map(relativePath)),
    forbiddenImports: forbiddenImports.sort((a, b) => `${a.from}\u0000${a.to}`.localeCompare(`${b.from}\u0000${b.to}`)),
    sourcePolicyViolations: sourcePolicyViolations.sort((a, b) => `${a.file}\u0000${a.line}`.localeCompare(`${b.file}\u0000${b.line}`)),
    packageFamilies,
  }
}

function baselineFromReport(report) {
  const moduleSizeExceptions = Object.fromEntries(
    Object.entries(report.moduleSizes)
      .filter(([, lineCount]) => lineCount > DEFAULT_MAX_LINES)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([file, lineCount]) => [file, { maxLines: lineCount }]),
  )
  const ratchetRules = new Set(SOURCE_POLICY_RULES.filter((rule) => rule.ratchet === "count").map((rule) => rule.name))
  const sourcePolicyCounts = {}
  for (const violation of report.sourcePolicyViolations) {
    if (!ratchetRules.has(violation.rule)) continue
    sourcePolicyCounts[violation.file] ??= {}
    sourcePolicyCounts[violation.file][violation.rule] = (sourcePolicyCounts[violation.file][violation.rule] ?? 0) + 1
  }
  return {
    version: 2,
    defaultMaxLines: DEFAULT_MAX_LINES,
    moduleSizeExceptions,
    importCycleExceptions: report.cycles,
    forbiddenImportExceptions: report.forbiddenImports,
    sourcePolicyExceptions: report.sourcePolicyViolations.filter((violation) => !ratchetRules.has(violation.rule)),
    sourcePolicyCounts,
    duplicatePackageFamilies: Object.fromEntries(report.packageFamilies.map((family) => [family.name, family.packages])),
  }
}

function exceptionEdgeKey(edge) {
  return `${edge.from}\u0000${edge.to}`
}

function sourcePolicyKey(violation) {
  return `${violation.file}\u0000${violation.line}\u0000${violation.rule}`
}

function sourcePolicyCountMap(violations) {
  const counts = {}
  for (const violation of violations) {
    counts[violation.file] ??= {}
    counts[violation.file][violation.rule] = (counts[violation.file][violation.rule] ?? 0) + 1
  }
  return counts
}

export function reportAgainstBaseline(report, baseline) {
  const maxLines = Number(baseline.defaultMaxLines ?? DEFAULT_MAX_LINES)
  const sizeViolations = []
  const improvedExceptions = []
  for (const [file, lineCount] of Object.entries(report.moduleSizes)) {
    const exception = baseline.moduleSizeExceptions?.[file]
    if (lineCount <= maxLines) continue
    if (!exception) sizeViolations.push(`${file} has ${lineCount} lines (limit ${maxLines})`)
    else if (lineCount > exception.maxLines) sizeViolations.push(`${file} grew from ${exception.maxLines} to ${lineCount} lines`)
  }
  for (const [file, exception] of Object.entries(baseline.moduleSizeExceptions ?? {})) {
    if ((report.moduleSizes[file] ?? maxLines) < exception.maxLines) improvedExceptions.push(file)
  }

  const baselineCycles = new Set((baseline.importCycleExceptions ?? []).map(cycleKey))
  const cycleViolations = report.cycles.filter((cycle) => !baselineCycles.has(cycleKey(cycle)))
  const baselineEdges = new Set((baseline.forbiddenImportExceptions ?? []).map(exceptionEdgeKey))
  const forbiddenViolations = report.forbiddenImports.filter((edge) => !baselineEdges.has(exceptionEdgeKey(edge)))
  const baselineSourcePolicies = new Set((baseline.sourcePolicyExceptions ?? []).map(sourcePolicyKey))
  const ratchetRules = new Set(SOURCE_POLICY_RULES.filter((rule) => rule.ratchet === "count").map((rule) => rule.name))
  const sourcePolicyViolations = report.sourcePolicyViolations.filter((violation) => (
    !ratchetRules.has(violation.rule) && !baselineSourcePolicies.has(sourcePolicyKey(violation))
  ))
  const currentSourcePolicyCounts = sourcePolicyCountMap(report.sourcePolicyViolations)
  const sourcePolicyRatchetViolations = []
  for (const [file, rules] of Object.entries(currentSourcePolicyCounts)) {
    for (const [rule, count] of Object.entries(rules)) {
      if (!ratchetRules.has(rule)) continue
      const baselineCount = baseline.sourcePolicyCounts?.[file]?.[rule]
      if (baselineCount === undefined) {
        sourcePolicyRatchetViolations.push(`${file} has ${count} new ${rule} violation${count === 1 ? "" : "s"}`)
      } else if (count > baselineCount) {
        sourcePolicyRatchetViolations.push(`${file} added ${count - baselineCount} ${rule} violation${count - baselineCount === 1 ? "" : "s"} (${baselineCount} -> ${count})`)
      }
    }
  }
  const duplicateViolations = []
  const duplicateImprovements = []
  for (const family of report.packageFamilies) {
    const previous = baseline.duplicatePackageFamilies?.[family.name] ?? []
    const added = family.packages.filter((name) => !previous.includes(name))
    if (added.length > 0) duplicateViolations.push(`${family.name}: added ${added.join(", ")}`)
    if (family.packages.length > previous.length) duplicateViolations.push(`${family.name}: ${previous.length} packages -> ${family.packages.length}`)
    if (family.packages.length < previous.length) duplicateImprovements.push(`${family.name}: ${previous.length} packages -> ${family.packages.length}`)
  }

  return {
    sizeViolations,
    cycleViolations,
    forbiddenViolations,
    sourcePolicyViolations,
    sourcePolicyRatchetViolations,
    duplicateViolations,
    improvedExceptions,
    duplicateImprovements,
    passed: sizeViolations.length + cycleViolations.length + forbiddenViolations.length + sourcePolicyViolations.length + sourcePolicyRatchetViolations.length + duplicateViolations.length === 0,
  }
}

function printReport(report, comparison, asJson) {
  if (asJson) {
    console.log(JSON.stringify({ report, comparison }, null, 2))
    return
  }
  const sizes = Object.values(report.moduleSizes)
  console.log(`Architecture report: ${sizes.length} production modules; ${report.cycles.length} import cycles; ${report.forbiddenImports.length} forbidden edges.`)
  for (const family of report.packageFamilies) {
    console.log(`  ${family.name}: ${family.packages.join(", ") || "none"}`)
  }
  if (comparison.improvedExceptions.length > 0) console.log(`  Baseline cleanup candidates: ${comparison.improvedExceptions.join(", ")}`)
  if (comparison.duplicateImprovements.length > 0) console.log(`  Dependency cleanup candidates: ${comparison.duplicateImprovements.join(", ")}`)
  const violations = [
    ...comparison.sizeViolations,
    ...comparison.cycleViolations.map((cycle) => `new import cycle: ${cycle.join(" -> ")} -> ${cycle[0]}`),
    ...comparison.forbiddenViolations.map((edge) => `new forbidden import: ${edge.from} -> ${edge.to}`),
    ...comparison.sourcePolicyViolations.map((violation) => `new ${violation.rule} violation: ${violation.file}:${violation.line}`),
    ...comparison.sourcePolicyRatchetViolations,
    ...comparison.duplicateViolations,
  ]
  if (violations.length > 0) {
    console.error("Architecture guard failed:")
    for (const violation of violations) console.error(`  - ${violation}`)
  } else {
    console.log("Architecture guard passed against the checked-in baseline.")
  }
}

const args = new Set(process.argv.slice(2))
if (args.has("--write-baseline") || args.has("--json") || process.argv[1]?.endsWith("check-architecture.mjs")) {
  const report = await scanArchitecture()
  if (args.has("--write-baseline")) {
    await mkdir(path.dirname(BASELINE_PATH), { recursive: true })
    await writeFile(BASELINE_PATH, `${JSON.stringify(baselineFromReport(report), null, 2)}\n`)
    if (!args.has("--json")) console.log(`Wrote architecture baseline: ${path.relative(ROOT, BASELINE_PATH)}`)
    printReport(report, { passed: true, improvedExceptions: [], duplicateImprovements: [], sizeViolations: [], cycleViolations: [], forbiddenViolations: [], sourcePolicyViolations: [], sourcePolicyRatchetViolations: [], duplicateViolations: [] }, args.has("--json"))
  } else {
    let baseline
    try {
      baseline = await readJson(BASELINE_PATH)
    } catch (error) {
      console.error(`Missing or unreadable ${path.relative(ROOT, BASELINE_PATH)}. Run: bun run check:architecture:update-baseline`)
      console.error(error instanceof Error ? error.message : String(error))
      process.exitCode = 1
    }
    if (baseline) {
      const comparison = reportAgainstBaseline(report, baseline)
      printReport(report, comparison, args.has("--json"))
      if (!comparison.passed) process.exitCode = 1
    }
  }
}
