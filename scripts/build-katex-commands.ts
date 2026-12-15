/**
 * Writes the LaTeX commands KaTeX (the editor's and the PDF's math renderer) knows to
 * crates/underleaf-check/assets/katex-commands.txt, which `document_check` uses to name an equation that
 * would print as red raw source. Run after updating katex: `bun scripts/build-katex-commands.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

const bundle = readFileSync(createRequire(import.meta.url).resolve("katex/dist/katex.js"), "utf8")
const names = new Set<string>()
for (const match of bundle.matchAll(/["']\\\\([a-zA-Z]+)["']/g)) names.add(match[1]!)
// Handled by the page before KaTeX sees them (labels and numbering of display equations).
for (const name of ["label", "nonumber", "notag", "eqref", "ref"]) names.add(name)
const out = path.join(import.meta.dirname, "../crates/underleaf-check/assets/katex-commands.txt")
writeFileSync(out, [...names].sort().join("\n") + "\n")
console.log(`${names.size} commands`)
