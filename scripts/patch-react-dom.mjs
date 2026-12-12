#!/usr/bin/env node
// Stops React from walking the whole editor on every commit.
//
// Before each commit React records the selection of the focused element so it
// can put it back if the commit moves focus. For a contenteditable it does
// that by walking every DOM node inside it and adding up text lengths
// (commitBeforeMutationEffects → getSelectionInformation). The editor is one
// contenteditable holding the whole document, so on a long document every
// keystroke paid that walk once per commit: about 23 ms at 800 blocks, more
// than a frame on its own. Slate keeps the DOM selection itself after each
// render, so React's copy is never needed. The patch skips the walk for a
// contenteditable (React still restores focus); inputs and textareas, which
// read selectionStart directly, are untouched.
//
// Runs from "postinstall" like patch-drawesome.mjs. Idempotent: a file that
// already carries the marker is left alone; a file whose anchor is missing
// (React changed) fails the install loudly rather than shipping it unpatched.
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const CJS = join(ROOT, "node_modules", "react-dom", "cjs")
const FILES = [
  "react-dom-client.production.js",
  "react-dom-client.development.js",
  "react-dom-profiling.profiling.js",
  "react-dom-profiling.development.js",
]
const MARKER = "/* underleaf: no contenteditable selection walk */"
const ANCHOR = /(root = getActiveElementDeep\(root\);\s*)if \(hasSelectionCapabilities\(root\)\) \{/g

let failed = false
for (const name of FILES) {
  const file = join(CJS, name)
  let source
  try {
    source = readFileSync(file, "utf8")
  } catch {
    continue
  }
  if (source.includes(MARKER)) continue
  const matches = source.match(ANCHOR) ?? []
  if (matches.length !== 1) {
    console.error(`patch-react-dom: expected one anchor in ${name}, found ${matches.length}`)
    failed = true
    continue
  }
  writeFileSync(
    file,
    source.replace(
      ANCHOR,
      `$1if (hasSelectionCapabilities(root) && "true" !== root.contentEditable ${MARKER}) {`,
    ),
  )
}
if (failed) process.exit(1)
