// Checks rules that used to live only as prose in AGENTS.md and CLAUDE.md, so
// they fail CI instead of relying on an agent having read them.
//
//   tauri-commands     every command in generate_handler! is in build.rs and has
//                      allow-<name> in capabilities/default.json, and nothing extra
//   instruction-paths  every file path the root instructions name exists
//   instruction-scripts every `bun run <script>` they name is in package.json
import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const TAURI = "apps/tauri/src-tauri"
export const INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md"]

const read = (file, root = ROOT) => readFileSync(path.join(root, file), "utf8")

/** Names inside `tauri::generate_handler![...]`, without their module path. */
export function handlerCommands(libSource) {
  const match = libSource.match(/generate_handler!\[([^\]]*)\]/)
  if (!match) throw new Error("generate_handler! not found")
  return match[1].split(",").map((name) => name.trim().split("::").pop()).filter(Boolean)
}

/** Names in build.rs' AppManifest `.commands(&[...])`. */
export function manifestCommands(buildSource) {
  const match = buildSource.match(/\.commands\(&\[([^\]]*)\]\)/)
  if (!match) throw new Error("AppManifest .commands(&[...]) not found in build.rs")
  return [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])
}

/** Command names granted as allow-<name> (dashes) in a capability file. */
export function capabilityCommands(capability) {
  return capability.permissions
    .map((p) => (typeof p === "string" ? p : p.identifier))
    .filter((p) => p.startsWith("allow-"))
    .map((p) => p.slice("allow-".length).replaceAll("-", "_"))
}

export function compareTauriCommands({ handler, manifest, capability }) {
  const problems = []
  const sets = { "generate_handler!": new Set(handler), "build.rs commands": new Set(manifest), "capabilities/default.json allow-*": new Set(capability) }
  const all = new Set([...handler, ...manifest, ...capability])
  for (const name of [...all].sort()) {
    const missing = Object.entries(sets).filter(([, set]) => !set.has(name)).map(([where]) => where)
    if (missing.length) problems.push(`tauri command ${name} is missing from ${missing.join(" and ")}`)
  }
  return problems
}

export function checkTauriCommands(root = ROOT) {
  return compareTauriCommands({
    handler: handlerCommands(read(`${TAURI}/src/lib.rs`, root)),
    manifest: manifestCommands(read(`${TAURI}/build.rs`, root)),
    capability: capabilityCommands(JSON.parse(read(`${TAURI}/capabilities/default.json`, root))),
  })
}

const PATH_LIKE = /\.(?:ts|tsx|mjs|js|rs|json|md|css|sh|ps1|yml|toml)$/

/** Backticked repository paths in a Markdown file (globs, placeholders, URLs and `@/` aliases resolved or skipped). */
export function referencedPaths(markdown) {
  const out = new Set()
  for (const [, raw] of markdown.matchAll(/`([^`\s]+)`/g)) {
    let p = raw.replace(/[:#].*$/, "").replace(/\/$/, "")
    if (/^https?:|[<>*{}$|]|^\.\.\.|^~/.test(p)) continue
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
      // Without an extension a slash may be a protocol method (`session/new`) or
      // a build output; check it only when its first segment is a real directory.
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
      else out.push(rel)
      if (entry.isDirectory()) out.push(rel)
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
  const problems = [...checkTauriCommands(), ...checkInstructionPaths()]
  if (problems.length) {
    console.error("Repository rules failed:")
    for (const problem of problems) console.error(`  - ${problem}`)
    process.exitCode = 1
  } else {
    console.log("Repository rules passed: Tauri commands agree, instruction paths and scripts exist.")
  }
}
