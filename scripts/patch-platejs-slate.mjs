#!/usr/bin/env node
// Lets undo go back further than 100 steps.
//
// @platejs/slate's history keeps only the last 100 undo batches (a fixed
// `while (undos.length > 100) undos.shift()`), so after a long editing session
// Cmd+Z silently stopped going back. Batches are small (one per word typed,
// paste or command), so 1,000 of them costs little.
//
// Runs from "postinstall" like patch-react-dom.mjs. Idempotent: a file that
// already carries the marker is left alone; a file whose anchor is missing
// (the package changed) fails the install loudly rather than shipping it unpatched.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const MARKER = "/* underleaf: longer undo */"
const ANCHOR = /while \(undos\.length > 100\) undos\.shift\(\);/g
export const UNDO_LIMIT = 1000

function files() {
  const found = []
  const flat = join(ROOT, "node_modules", "@platejs", "slate", "dist")
  if (existsSync(join(flat, "index.js"))) found.push(join(flat, "index.js"))
  const bun = join(ROOT, "node_modules", ".bun")
  if (existsSync(bun)) {
    for (const entry of readdirSync(bun)) {
      if (!entry.startsWith("@platejs+slate@")) continue
      const file = join(bun, entry, "node_modules", "@platejs", "slate", "dist", "index.js")
      if (existsSync(file) && !found.includes(file)) found.push(file)
    }
  }
  return found
}

let failed = false
for (const file of files()) {
  const source = readFileSync(file, "utf8")
  if (source.includes(MARKER)) continue
  const matches = source.match(ANCHOR) ?? []
  if (matches.length !== 1) {
    console.error(`patch-platejs-slate: expected one anchor in ${file}, found ${matches.length}`)
    failed = true
    continue
  }
  writeFileSync(file, source.replace(ANCHOR, `while (undos.length > ${UNDO_LIMIT}) undos.shift(); ${MARKER}`))
}
if (failed) process.exit(1)
