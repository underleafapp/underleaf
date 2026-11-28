// Font acquisition pipeline (Phase 1 of the font catalog).
//
// Reads src/lib/fonts.ts (the single source of truth), downloads the
// upstream variable/static fonts + OFL license from google/fonts, then hands
// off to build.py which instantiates static faces, subsets them to latin and
// verifies every file against the catalog.
//
// Usage: bun scripts/fonts/acquire.mjs
// Requires: python3 + fontTools (`pip3 install fonttools`).

import { mkdirSync, writeFileSync, readFileSync } from "node:fs"
import { join, dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { FONT_CATALOG, fontFacesForFamily } from "../../src/lib/fonts.ts"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const WORK = join(ROOT, ".fonts-work")
const OUT = join(ROOT, "public/fonts/catalog")

const GH_RAW = "https://raw.githubusercontent.com/google/fonts/main"
const GH_API = "https://api.github.com/repos/google/fonts/contents"

async function listDir(dir) {
  const res = await fetch(`${GH_API}/${dir}`)
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${dir}`)
  return res.json()
}

async function download(url, dest) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`download ${res.status} ${url}`)
  const buf = Buffer.from(await res.arrayBuffer())
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, buf)
  return buf
}

// Maps an instance spec to the upstream file that provides it.
// Variable fonts carry every weight in one file; ibm-plex-mono ships statics.
const STATIC_ONLY = new Set(["ibm-plex-mono"])

function googleDir(family) {
  const m = /google\/fonts\/tree\/main\/(ofl\/[a-z0-9]+)/.exec(family.source ?? "")
  if (!m) throw new Error(`no google/fonts dir in source for ${family.id}`)
  return m[1]
}

const manifest = { fonts: [] }

for (const family of FONT_CATALOG) {
  const faces = fontFacesForFamily(family)
  const dir = googleDir(family)
  const files = await listDir(dir)
  const ttf = files.filter((e) => e.type === "file" && e.name.endsWith(".ttf"))
  if (ttf.length === 0) throw new Error(`no ttf files in ${dir}`)

  const rawDir = join(WORK, family.id)
  const sources = { regular: null, italic: null }

  if (STATIC_ONLY.has(family.id)) {
    const pick = (name) => {
      const hit = ttf.find((e) => e.name === name)
      if (!hit) throw new Error(`missing ${name} in ${dir}`)
      return `${GH_RAW}/${dir}/${name}`
    }
    const prefix = family.family.replace(/\s/g, "")
    sources.regular = { url: pick(`${prefix}-Regular.ttf`), kind: "static" }
    sources.bold = { url: pick(`${prefix}-Bold.ttf`), kind: "static" }
    sources.italic = { url: pick(`${prefix}-Italic.ttf`), kind: "static" }
    sources.boldItalic = { url: pick(`${prefix}-BoldItalic.ttf`), kind: "static" }
  } else {
    const vf = ttf.filter((e) => /\[/.test(e.name))
    if (vf.length === 0) throw new Error(`no variable fonts in ${dir} for ${family.id}`)
    const italicVf = vf.find((e) => /-Italic\[/.test(e.name))
    const normalVf = vf.find((e) => !/-Italic\[/.test(e.name))
    sources.regular = { url: `${GH_RAW}/${dir}/${normalVf.name}`, kind: "variable" }
    sources.italic = italicVf
      ? { url: `${GH_RAW}/${dir}/${italicVf.name}`, kind: "variable" }
      : null
  }

  if (!sources.regular) throw new Error(`no regular source for ${family.id}`)
  if (faces.some((face) => face === "italic" || face === "boldItalic") && sources.regular.kind === "variable" && !sources.italic) {
    throw new Error(`no italic variable font for ${family.id}`)
  }

  const rawFiles = {}
  for (const [key, src] of Object.entries(sources)) {
    if (!src) continue
    if (src.kind === "static") {
      rawFiles[key] = join(rawDir, `${key}.ttf`)
      await download(src.url, rawFiles[key])
    } else {
      const name = key === "regular" || key === "bold" ? "upright" : "italic"
      rawFiles[key] = join(rawDir, `${name}.ttf`)
      await download(src.url, rawFiles[key])
    }
  }

  const license = await download(`${GH_RAW}/${dir}/OFL.txt`, join(OUT, family.id, "OFL.txt"))
  if (!license.toString("utf8").includes("SIL OPEN FONT LICENSE")) {
    throw new Error(`unexpected license file for ${family.id}`)
  }

  manifest.fonts.push({
    id: family.id,
    family: family.family,
    instances: faces.map((name) => {
      const [weight, style] = name === "regular"
        ? [400, "upright"]
        : name === "bold"
          ? [700, "upright"]
          : name === "italic"
            ? [400, "italic"]
            : [700, "italic"]
      const isStatic = STATIC_ONLY.has(family.id)
      const source = isStatic ? rawFiles[name] : rawFiles[style === "upright" ? "regular" : "italic"]
      return { name, weight, style, source }
    }),
  })
  console.log(`fetched ${family.id} (${family.family})`)
}

writeFileSync(join(WORK, "manifest.json"), JSON.stringify(manifest, null, 2))
console.log(`manifest: ${join(WORK, "manifest.json")} (${manifest.fonts.length} families)`)

const res = spawnSync("python3", [join(ROOT, "scripts/fonts/build.py"), join(WORK, "manifest.json"), OUT], {
  stdio: "inherit",
})
if (res.status !== 0) process.exit(res.status ?? 1)

const size = (p) => readFileSync(p).length
const fileFor = (name) =>
  name === "boldItalic" ? "bold-italic.ttf" : `${name}.ttf`
console.log("\nbuilt fonts:")
for (const family of manifest.fonts) {
  for (const inst of family.instances) {
    const out = join(OUT, family.id, fileFor(inst.name))
    console.log(`  ${family.family} ${inst.name}: ${size(out)} bytes`)
  }
}
