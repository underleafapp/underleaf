#!/usr/bin/env node
// Keeps a caret the person just moved with the keyboard from being put back.
//
// Slate lets the browser move the caret for some keys (Shift+arrows, Up and
// Down, Home, End) and copies the DOM selection into the editor afterwards,
// throttled to every 100 ms. Copying it changes the editor's selection, which
// renders, and React runs that render in a later task. Chromium runs input
// before such tasks, so a second key can move the caret natively before the
// render lands; the render's layout effect then finds the DOM selection
// different from the editor's and puts the older one back. The keypress is
// lost: holding Shift+Left drops a character, ArrowDown stays on the line.
//
// The patch: when the editor's selection is still exactly the one Slate last
// knew to match the DOM (no operation has changed it since) and a navigation
// key was pressed in the last second, the DOM selection is the person's, so the
// editor takes it instead of overwriting it. Anything else (an operation set a
// new selection, a re-render moved the DOM caret) keeps Slate's behavior.
//
// Runs from "postinstall" like patch-react-dom.mjs. Idempotent; a missing
// anchor (slate-react changed) fails the install loudly.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const MARKER = "/* underleaf: keep keyboard-moved caret */"

function packages() {
  const found = []
  const flat = join(ROOT, "node_modules", "slate-react")
  if (existsSync(flat)) found.push(flat)
  const bun = join(ROOT, "node_modules", ".bun")
  if (existsSync(bun)) {
    for (const entry of readdirSync(bun)) {
      if (!entry.startsWith("slate-react@")) continue
      const dir = join(bun, entry, "node_modules", "slate-react")
      if (existsSync(dir)) found.push(dir)
    }
  }
  return found
}

/** [anchor, replacement] pairs; `S` matches the optional `slate.` prefix of the CommonJS build. */
const S = "((?:slate\\.)?)"
const EDITS = [
  // The DOM already matches the editor: remember this selection as the matching one.
  [new RegExp(`(if \\(slateRange && ${S}Range\\.equals\\(slateRange, selection\\)\\) \\{)`), (m, a) => `${a} state.ulSynced = selection;`],
  // Out of sync: if only the person's keyboard can have moved it, take the DOM's.
  [
    new RegExp(`(\\n(\\s*)// Otherwise the DOM selection is out of sync, so update it\\.\\n)`),
    (m, a, indent) =>
      `${a}${indent}if (!forceChange && selection && state.ulSynced === selection && hasDomSelectionInEditor && performance.now() - (state.ulNavAt || 0) < 1000 && !ReactEditor.isComposing(editor) && !state.isDraggingInternally) {
${indent}  var ulRange = ReactEditor.toSlateRange(editor, domSelection, { exactMatch: false, suppressThrow: true });
${indent}  if (ulRange && ReactEditor.hasRange(editor, ulRange)) {
${indent}    ULTRANSFORMS.select(editor, ulRange);
${indent}    state.ulSynced = editor.selection;
${indent}    return;
${indent}  }
${indent}}
`,
  ],
  // After Slate writes the DOM selection, the two match.
  [/(if \(domSelection\.rangeCount <= 1\) \{\n\s*setDomSelection\(\);)/, (m, a) => `${a} state.ulSynced = editor.selection;`],
  // After Slate copies the DOM selection in, the two match.
  [new RegExp(`(\\n\\s*${S}Transforms\\.select\\(editor, range\\);)(\\n\\s*\\} else \\{\\n\\s*androidInputManager)`), (m, a, _s, b) => `${a} state.ulSynced = editor.selection;${b}`],
  // Note navigation keys.
  [
    /(\n(\s*)window\.document\.addEventListener\('selectionchange', onSelectionChange\);)/,
    (m, a, indent) => `${a}\n${indent}var ulOnNavKey = e => { if (/^(Arrow|Home$|End$|Page)/.test(e.key)) state.ulNavAt = performance.now(); };\n${indent}window.document.addEventListener('keydown', ulOnNavKey, true);`,
  ],
  [
    /(\n(\s*)window\.document\.removeEventListener\('selectionchange', onSelectionChange\);)/,
    (m, a, indent) => `${a}\n${indent}window.document.removeEventListener('keydown', ulOnNavKey, true);`,
  ],
]

let failed = false
let patched = 0
for (const dir of packages()) {
  for (const name of ["dist/index.es.js", "dist/index.js"]) {
    const file = join(dir, name)
    if (!existsSync(file)) continue
    let source = readFileSync(file, "utf8")
    if (source.includes(MARKER)) continue
    const transforms = /\bslate\.Transforms\.select\(/.test(source) ? "slate.Transforms" : "Transforms"
    const reactEditor = /\bslateDom\.DOMEditor|\bReactEditor\b/.test(source) ? "ReactEditor" : "ReactEditor"
    for (const [anchor, replace] of EDITS) {
      const count = (source.match(new RegExp(anchor.source, "g")) ?? []).length
      if (count !== 1) {
        console.error(`patch-slate-react: expected one match of ${anchor} in ${file}, found ${count}`)
        failed = true
        break
      }
      source = source.replace(anchor, replace)
    }
    if (failed) break
    source = source.replaceAll("ULTRANSFORMS", transforms).replaceAll("ReactEditor.", `${reactEditor}.`)
    writeFileSync(file, `${MARKER}\n${source}`)
    patched++
  }
}
if (failed) process.exit(1)
if (patched) console.log(`patch-slate-react: patched ${patched} file(s)`)
