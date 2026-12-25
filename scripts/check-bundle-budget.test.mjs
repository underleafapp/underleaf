import { readFile } from "node:fs/promises"
import test from "node:test"
import assert from "node:assert/strict"
import {
  assertBudgets,
  baselineSnapshot,
  buildReport,
  classifyAsset,
  compareReport,
  parseBaseline,
  parseBundleStats,
} from "./bundle-budget.mjs"

const asset = (fileName, modules, options = {}) => ({
  fileName,
  name: fileName.replace(/^assets\//, "").replace(/\.js$/, ""),
  isEntry: false,
  imports: [],
  modules: modules.map((id) => ({ id, renderedLength: 10 })),
  rawBytes: 100,
  gzipBytes: 50,
  ...options,
})

function sampleStats() {
  return {
    generatedAt: "2026-09-11T00:00:00.000Z",
    assets: [
      asset("assets/home.js", ["/workspace/src/routes/home.tsx"], {
        name: "home",
        isEntry: true,
        imports: ["assets/vendor.js"],
        rawBytes: 120,
        gzipBytes: 60,
      }),
      asset("assets/vendor.js", ["/workspace/node_modules/lucide-react/dist/index.js"], {
        name: "vendor",
        rawBytes: 80,
        gzipBytes: 40,
      }),
      asset("assets/document-editor-page.js", ["/workspace/src/routes/document-editor-page.tsx"], {
        name: "document-editor-page",
        imports: ["assets/editor.js", "assets/print.js", "assets/base-ui.js"],
        rawBytes: 200,
        gzipBytes: 100,
      }),
      asset("assets/editor.js", ["/workspace/src/editor/document.ts"], {
        name: "editor",
        rawBytes: 140,
        gzipBytes: 70,
      }),
      asset("assets/print.js", ["/workspace/node_modules/katex/dist/katex.mjs"], {
        name: "print",
        rawBytes: 160,
        gzipBytes: 80,
      }),
      asset("assets/base-ui.js", ["/workspace/node_modules/@base-ui/react/menu.js"], {
        name: "base-ui",
        rawBytes: 90,
        gzipBytes: 45,
      }),
    ],
  }
}

test("parses bundle stats and rejects malformed payloads", () => {
  assert.equal(parseBundleStats(JSON.stringify({ assets: [] })).assets.length, 0)
  assert.throws(() => parseBundleStats("not json"), /Invalid bundle stats JSON/)
  assert.throws(() => parseBundleStats({ assets: [{ name: "missing filename" }] }), /missing a fileName/)
  assert.throws(() => parseBaseline({ version: 2 }), /Unsupported bundle baseline version/)
})

test("classifies route, editor, print, and vendor modules including scoped packages", () => {
  assert.deepEqual(
    classifyAsset(
      asset("assets/print.js", [
        "/workspace/src/editor/export/print/print-view.ts",
        "/workspace/node_modules/katex/dist/katex.mjs",
      ]),
    ),
    { route: false, editor: true, print: true, vendor: true },
  )
})

test("builds deterministic category closures and duplicate-library usage", () => {
  const report = buildReport({
    stats: sampleStats(),
    packageJson: { dependencies: { "@base-ui/react": "1", "lucide-react": "1" } },
    globalCssBytes: 12,
  })
  assert.deepEqual(
    Object.fromEntries(Object.entries(report.chunks).map(([name, summary]) => [name, [summary.chunkCount, summary.gzipBytes]])),
    {
      route: [2, 160],
      editor: [1, 70],
      print: [1, 80],
      vendor: [3, 165],
      unique: [6, 395],
    },
  )
  assert.equal(report.gates.editorGzipBytes, 215)
  assert.deepEqual(Object.keys(report.duplicateLibraries["icons"]), ["lucide-react"])
  assert.deepEqual(Object.keys(report.duplicateLibraries["ui-primitives"]), ["@base-ui/react"])
  assert.deepEqual(report.chunks.unique.chunks.map((chunk) => chunk.fileName), [
    "assets/document-editor-page.js",
    "assets/print.js",
    "assets/editor.js",
    "assets/home.js",
    "assets/base-ui.js",
    "assets/vendor.js",
  ])
})

test("baseline snapshots and drift comparisons are stable and machine-readable", () => {
  const report = buildReport({ stats: sampleStats(), packageJson: { dependencies: { "lucide-react": "1" } } })
  const first = baselineSnapshot(report)
  const second = baselineSnapshot(report)
  assert.deepEqual(first, second)
  assert.deepEqual(parseBaseline(JSON.stringify(first)), first)

  const changed = buildReport({
    stats: { ...sampleStats(), assets: sampleStats().assets.map((item) => item.fileName === "assets/home.js" ? { ...item, gzipBytes: 61 } : item) },
    packageJson: { dependencies: { "lucide-react": "1" } },
  })
  const comparison = compareReport(changed, first)
  assert.equal(comparison.categoryDelta.route.gzipBytes, 1)
  assert.equal(comparison.categoryDelta.unique.gzipBytes, 1)
})

test("validates the checked-in baseline and enforces budgets", async () => {
  const checkedIn = parseBaseline(await readFile("scripts/bundle-budget-baseline.json", "utf8"))
  assert.equal(checkedIn.version, 1)
  assert.deepEqual(Object.keys(checkedIn.chunks), ["route", "editor", "print", "vendor", "unique"])

  const report = buildReport({
    stats: sampleStats(),
    globalCssBytes: 10,
    budgets: { shellGzipBytes: 1, editorGzipBytes: 1, globalCssGzipBytes: 1 },
  })
  assert.throws(() => assertBudgets(report), /Shell static closure exceeded/)
})
