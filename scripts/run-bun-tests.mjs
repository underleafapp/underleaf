#!/usr/bin/env node
// Runs the Node-eligible test subset under `bun test` (Bun 1.4 maps the
// "vitest" specifier onto its own runner, so no import changes are needed).
//
// A file is eligible when it touches none of the environments/APIs that bun
// test does not yet provide parity for:
//   - DOM-dependent tests (.tsx, @testing-library, @tiptap, direct DOM refs)
//   - vi.resetModules (no module-registry invalidation under bun)
//   - fake timers beyond useFakeTimers (vi.setSystemTime et al. missing)
//
// Each file runs in its own bun process: bun scopes vi.mock() to the process
// rather than the file, so batching files would leak module mocks across
// suites. Per-file processes keep parity with vitest's default isolation.
//
// The complement of this set keeps running under Vitest (`bun run test:run`).
// As bun closes these gaps, delete exclusions here — or retire this script
// once everything is eligible.

import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { spawn } from "node:child_process"

const ROOTS = ["src", "functions", "electron"]
const MAX_CONCURRENCY = 2
const EXCLUDE_PATTERNS = [/[/\\]integration[/\\]/, /\.fragile\.test\.ts$/, /[/\\]__snapshots__[/\\]/]
const CONTENT_EXCLUSIONS = [
  { reason: "dom", re: /\b(document|window|navigator|localStorage|sessionStorage|matchMedia|ResizeObserver|IntersectionObserver|requestAnimationFrame|cancelAnimationFrame|getComputedStyle|HTMLElement|HTMLCanvasElement|HTMLImageElement|MutationObserver|DOMParser|createObjectURL|caches)\b/ },
  { reason: "testing-library", re: /@testing-library\// },
  { reason: "tiptap", re: /@tiptap\// },
  { reason: "resetModules", re: /\bvi\.resetModules\b/ },
  { reason: "fake-timers", re: /useFakeTimers|setSystemTime|advanceTimersByTime|advanceTimersToNextTimer/ },
]

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

function runOne(file) {
  return new Promise((resolve) => {
    const child = spawn("bun", ["test", file], { stdio: ["ignore", "pipe", "pipe"] })
    let output = ""
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output += chunk })
    child.on("close", (code) => resolve({ file, code, output }))
  })
}

async function main() {
  const skipped = []
  const candidates = []
  for (const root of ROOTS) {
    if (!statSync(root, { throwIfNoEntry: false })) continue
    for (const file of walk(root)) {
      if (!file.endsWith(".test.ts")) continue
      if (EXCLUDE_PATTERNS.some((re) => re.test(file))) continue
      const source = readFileSync(file, "utf8")
      const hit = CONTENT_EXCLUSIONS.find(({ re }) => re.test(source))
      if (hit) {
        skipped.push(`${relative(".", file)} [${hit.reason}]`)
        continue
      }
      candidates.push(relative(".", file))
    }
  }

  console.log(`${candidates.length} eligible files (${skipped.length} skipped for missing bun parity)\n`)

  const failures = []
  let index = 0
  async function worker() {
    while (index < candidates.length) {
      const file = candidates[index++]
      const { code, output } = await runOne(file)
      if (code !== 0) {
        failures.push(file)
        console.log(`FAIL ${file}`)
        console.log(output.split("\n").filter((l) => /^\(fail\)/.test(l)).join("\n"))
      }
    }
  }
  await Promise.all(Array.from({ length: MAX_CONCURRENCY }, worker))

  console.log(`\n${candidates.length - failures.length}/${candidates.length} files passed`)
  if (failures.length) {
    console.log(`\n${failures.length} failing files:`)
    for (const f of failures) console.log(`  ${f}`)
    process.exit(1)
  }
}

main()
