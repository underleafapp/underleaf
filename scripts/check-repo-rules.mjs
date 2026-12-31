// Checks rules that used to live only as prose in AGENTS.md and CLAUDE.md, so
// they fail CI instead of relying on an agent having read them.
//
//   engine-commands     every command the app passes to the engine is one the engine answers
//   instruction-paths   every file path the root instructions and skills name exists
//   instruction-scripts every `bun run <script>` they name is in package.json
//   instruction-budgets instruction and skill files do not grow past their size ceilings
import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
export const INSTRUCTION_FILES = [
  "AGENTS.md",
  "CLAUDE.md",
  "skills/underleaf/SKILL.md",
  ".claude/skills/release/SKILL.md",
]

// Ratchet-only character ceilings (current size + small headroom). Lower them
// when prose is moved into focused docs; do not raise them casually.
export const INSTRUCTION_BUDGETS = {
  "AGENTS.md": 36000,
  "CLAUDE.md": 11500,
  "skills/underleaf/SKILL.md": 8500,
  ".claude/skills/release/SKILL.md": 2600,
}

const read = (file, root = ROOT) => readFileSync(path.join(root, file), "utf8")

/** Commands the app's main process passes straight to the engine (`ENGINE_COMMANDS` in apps/desktop/src/main.ts). */
export function passedCommands(mainSource) {
  const match = mainSource.match(/ENGINE_COMMANDS = new Set\(\[([^\]]*)\]\)/)
  if (!match) throw new Error("ENGINE_COMMANDS not found in apps/desktop/src/main.ts")
  return [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])
}

/** Commands the engine answers: the `"name" =>` arms of its dispatch (crates/underleaf-engine/src/lib.rs). */
export function engineCommands(libSource) {
  return [...libSource.matchAll(/^\s*"([a-z_]+)"\s*=>/gm)].map((m) => m[1])
}

export function compareEngineCommands({ passed, answered }) {
  const known = new Set(answered)
  return passed.filter((name) => !known.has(name)).map((name) => `the app passes ${name} to the engine, which does not answer it`)
}

export function checkEngineCommands(root = ROOT) {
  return compareEngineCommands({
    passed: passedCommands(read("apps/desktop/src/main.ts", root)),
    answered: engineCommands(read("crates/underleaf-engine/src/lib.rs", root)),
  })
}

const PATH_LIKE = /\.(?:ts|tsx|mjs|js|rs|json|md|css|sh|ps1|yml|toml)$/
const GENERATED_PATH = /^(?:dist|target|src\/generated)(?:\/|$)/

/** Backticked repository paths in a Markdown file (globs, placeholders, URLs and `@/` aliases resolved or skipped). */
export function referencedPaths(markdown) {
  const out = new Set()
  for (const [, raw] of markdown.matchAll(/`([^`\s]+)`/g)) {
    let p = raw.replace(/[:#].*$/, "").replace(/\/$/, "")
    if (/^https?:|[<>*{}$|]|^\.\.\.|^~/.test(p)) continue
    if (/^\.[a-z0-9]+$/i.test(p)) continue // bare file extension like `.md`
    if (p.startsWith("@/")) p = `src/${p.slice(2)}`
    if (!p.includes("/") && !PATH_LIKE.test(p)) continue
    if (!/^[\w.@-]/.test(p) || p.split("/").some((part) => part === "")) continue
    out.add(p)
  }
  return [...out]
}

export function checkInstructionPaths(root = ROOT, files = INSTRUCTION_FILES) {
  const problems = []
  const scripts = JSON.parse(read("package.json", root)).scripts ?? {}
  for (const file of files) {
    if (!existsSync(path.join(root, file))) continue
    const text = read(file, root)
    for (const p of referencedPaths(text)) {
      if (p.startsWith("@") && !p.startsWith("@/")) continue // a package name
      if (GENERATED_PATH.test(p)) continue // CI checks a checkout before building
      // Without an extension a slash may be a protocol method (`session/new`) or
      // a repository path; check it only when its first segment is a real directory.
      if (!PATH_LIKE.test(p) && !existsSync(path.join(root, p.split("/")[0]))) continue
      const candidates = [p, path.join(path.dirname(file), p), ...[".ts", ".tsx", ".mjs", ".rs"].map((ext) => p + ext)]
      // Bare file names (`theme.ts`) and paths relative to a package or crate
      // are allowed when exactly one place in the tree could be meant; we only
      // flag names that point nowhere.
      if (candidates.some((c) => existsSync(path.join(root, c)))) continue
      if (!p.includes("/") || !/^(?:src|packages|crates|apps|scripts|public|docs|templates|\.github)\//.test(p)) {
        if (findByTail(root, p)) continue
      }
      problems.push(`${file} names \`${p}\`, which does not exist`)
    }
    for (const [, name] of text.matchAll(/\bbun run ([\w:.-]+)/g)) {
      if (!scripts[name]) problems.push(`${file} names \`bun run ${name}\`, which is not a package.json script`)
    }
  }
  return problems
}

export function checkInstructionBudgets(root = ROOT, budgets = INSTRUCTION_BUDGETS) {
  const problems = []
  for (const [file, maxChars] of Object.entries(budgets)) {
    const full = path.join(root, file)
    if (!existsSync(full)) continue
    const size = readFileSync(full, "utf8").length
    if (size > maxChars) {
      problems.push(`${file} is ${size} chars, over its ${maxChars}-char budget (move detail into focused docs instead of growing always-loaded instructions)`)
    }
  }
  return problems
}

let trackedFiles
function findByTail(root, tail) {
  trackedFiles ??= listFiles(root)
  return trackedFiles.some((file) => file === tail || file.endsWith(`/${tail}`))
}

function listFiles(root) {
  const out = []
  const skip = new Set(["node_modules", "target", "dist", ".git", "coverage"])
  const walk = (dir) => {
    for (const entry of readdirSafe(path.join(root, dir))) {
      if (skip.has(entry.name)) continue
      const rel = dir ? `${dir}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(rel)
      out.push(rel)
    }
  }
  walk("")
  return out
}

function readdirSafe(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

if (process.argv[1]?.endsWith("check-repo-rules.mjs")) {
  const problems = [...checkEngineCommands(), ...checkInstructionPaths(), ...checkInstructionBudgets()]
  if (problems.length) {
    console.error("Repository rules failed:")
    for (const problem of problems) console.error(`  - ${problem}`)
    process.exitCode = 1
  } else {
    console.log("Repository rules passed: engine commands agree, instruction paths, scripts, and budgets hold.")
  }
}
