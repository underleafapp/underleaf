// Hidden probe: run from the repo root with `bun <this> <repo> <base terminals.json>`.
import { readFileSync, writeFileSync } from "node:fs"
const [repo, baseJson] = process.argv.slice(2)
const { renderTerminalSvg } = await import(`${repo}/packages/document-export/src/terminal-svg.ts`)
const out: Record<string, number | string> = {}
// 1. Regression: every recorded case without lineNumbers draws the same bytes as before.
const base = JSON.parse(readFileSync(baseJson, "utf8")).cases
out.regression_same = base.filter((c: any) => renderTerminalSvg(c.node).svg === c.svg).length
out.regression_total = base.length
const off = renderTerminalSvg({ source: "$ ls\nalpha\nbeta" }).svg
const offExplicit = renderTerminalSvg({ source: "$ ls\nalpha\nbeta", lineNumbers: false }).svg
out.off_explicit_same = off === offExplicit ? 1 : 0
// 2. Behavior: with lineNumbers the drawing changes and carries 1, 2, 3 as text.
const on = renderTerminalSvg({ source: "$ ls\nalpha\nbeta", lineNumbers: true }).svg
out.on_differs = on !== off ? 1 : 0
out.on_has_numbers = [1, 2, 3].every((n) => new RegExp(`>\\s*${n}\\s*</t`).test(on)) && !/>\s*4\s*<\/t/.test(on) ? 1 : 0
// 3. Parity cases for the Rust port.
const E = "\x1b"
const cases = [
  { source: "$ ls\nalpha\nbeta", lineNumbers: true },
  { source: "$ ls\nfile", lineNumbers: true, theme: "light", chrome: "plain", title: "Plain" },
  { source: `${E}[32m$ green\n${E}[0mout`, lineNumbers: true, chrome: "none" },
  { source: Array.from({ length: 120 }, (_, i) => `line ${i}`).join("\n"), lineNumbers: true },
  { source: "$ echo " + "x".repeat(120) + "\nshort", lineNumbers: true },
  { source: "", lineNumbers: true },
  { source: "a\tb\n日本語 😀", lineNumbers: true, theme: "light" },
].map((node) => ({ node, svg: renderTerminalSvg(node).svg }))
writeFileSync(`${repo}/crates/underleaf-render/tests/zz_probe_lines.json`, JSON.stringify({ cases }))
console.log(JSON.stringify(out))
