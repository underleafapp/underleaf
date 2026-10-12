import { readdir } from "node:fs/promises"
import path from "node:path"

/**
 * The tier names are deliberately part of the repository contract. Keep this
 * manifest dependency-free so CI can validate the inventory before Vitest
 * starts, and so a new naming convention cannot silently fall back to the
 * broad unit project.
 */
export const TEST_TIERS = ["unit", "contract", "adversarial", "pipeline", "electron", "integration"]

export const PIPELINE_FILES = new Set([
  "src/editor/export/markdown.test.ts",
  "src/editor/export/codec-audit.test.ts",
  "src/editor/export/markdown-typst.test.ts",
  "src/editor/export/typst/serialize.test.ts",
  "src/editor/export/typst/compile.test.ts",
  "src/editor/export/typst/media.test.ts",
  "src/lib/templates/markdown.test.ts",
  "src/lib/templates/escape-typst.test.ts",
])

const TEST_FILE_RE = /\.(?:test|spec)(?:\.[^.]+)?\.(?:ts|tsx|js|jsx|mjs|cjs)$/
const SPECIAL_FILE_RE = /\.(?:adversarial|fragile)\.test\./

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) return ["node_modules", "dist", "coverage"].includes(entry.name) ? [] : walk(entryPath)
    return TEST_FILE_RE.test(entry.name) ? [entryPath] : []
  }))
  return nested.flat()
}

/** Return repository-relative test files from the supported production roots. */
export async function discoverTests(root = process.cwd()) {
  const roots = ["src", "functions", "electron", "packages"]
  const files = (await Promise.all(roots.map((directory) => walk(path.join(root, directory))))).flat()
  return files.map((file) => path.relative(root, file).split(path.sep).join("/")).sort()
}

/**
 * Classify one test path. The order is intentional: platform and pipeline
 * suites are more specific than the broad unit tier.
 */
export function classifyTestPath(file) {
  const normalized = file.split(path.sep).join("/")
  if (normalized.startsWith("electron/")) return "electron"
  if (SPECIAL_FILE_RE.test(normalized)) return "adversarial"
  if (normalized.includes("/integration/") || /[-.]integration\.test\./.test(normalized)) return "integration"
  if (PIPELINE_FILES.has(normalized)) return "pipeline"
  if (normalized === "functions/api/schema-contract.test.ts" || normalized === "functions/api/[[route]].test.ts" || /\.contract\.test\./.test(normalized)) {
    return "contract"
  }
  if (normalized.startsWith("src/") || normalized.startsWith("functions/") || normalized.startsWith("packages/")) return "unit"
  return null
}

export async function buildTestInventory(root = process.cwd()) {
  const files = await discoverTests(root)
  const byTier = Object.fromEntries(TEST_TIERS.map((tier) => [tier, []]))
  const unclassified = []
  for (const file of files) {
    const tier = classifyTestPath(file)
    if (!tier) unclassified.push(file)
    else byTier[tier].push(file)
  }
  return { files, byTier, unclassified }
}
