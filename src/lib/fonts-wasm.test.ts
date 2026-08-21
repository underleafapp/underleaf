import { describe, it, expect, beforeAll, afterAll } from "vitest"
import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { resolve } from "node:path"
import { inflateSync } from "node:zlib"
import { createHash } from "node:crypto"
import { $typst, TypstSnippet } from "@myriaddreamin/typst.ts/contrib/snippet"
import { CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler"
import { FONT_CATALOG, catalogFontUrls, fontFacesForFamily } from "@/lib/fonts"
import { pdfHasMagic } from "@/test/typst-wasm-server"

// Real-WASM integration test for the bundled font catalog. Runs the exact
// files the app ships (public/fonts/catalog/**) through the same preload
// path as production (URL-based preloadFonts), and proves:
//   1. every family loads and renders with its own glyphs (no silent
//      fallback to the embedded default),
//   2. static faces resolve correctly for bold/italic selection,
//   3. doc-level font selection works,
//   4. block-scoped #set text never leaks into following content.
//
// This file initializes its own $typst singleton; vitest isolates modules
// per file, so it cannot collide with the golden harness' compiler.

const require = createRequire(import.meta.url)
const WASM_PATH = require.resolve("@myriaddreamin/typst-ts-web-compiler/wasm")
const FONTS_DIR = resolve(import.meta.dirname, "../../public/fonts")

let server: Server | null = null

afterAll(() => {
  server?.close()
  server = null
})

const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex").slice(0, 16)

function rawContains(pdf: Uint8Array, needle: string): boolean {
  if (new TextDecoder().decode(pdf).includes(needle)) return true
  for (let i = 0; i < pdf.length - 1; i++) {
    if (pdf[i] === 0x78 && (pdf[i + 1] === 0x01 || pdf[i + 1] === 0x9c || pdf[i + 1] === 0xda)) {
      try {
        if (new TextDecoder().decode(inflateSync(pdf.slice(i))).includes(needle)) return true
      } catch {
        // not a zlib stream; keep scanning
      }
    }
  }
  return false
}

interface CompileOutcome {
  pdf: Uint8Array
  diagnostics: Array<{ severity: string; message: string }>
}

async function compileSource(source: string): Promise<CompileOutcome> {
  const compiler = await $typst.getCompiler()
  await compiler.reset()
  const destFile = `/tmp/fonts-wasm-${Math.random().toString(36).slice(2)}.typ`
  await compiler.addSource(destFile, source)
  const result = (await compiler.compile({
    mainFilePath: destFile,
    format: CompileFormatEnum.pdf,
    diagnostics: "full",
  })) as any
  return {
    pdf: result?.result as Uint8Array,
    diagnostics: (result?.diagnostics ?? []) as Array<{ severity: string; message: string }>,
  }
}

async function compileSetText(font: string, text: string): Promise<CompileOutcome> {
  return compileSource(`#set text(font: "${font}")\n${text}`)
}

function expectNoErrors(outcome: CompileOutcome): void {
  const errors = outcome.diagnostics.filter((d) => d.severity === "error")
  expect(errors.map((e) => e.message)).toEqual([])
}

describe("real WASM: bundled font catalog", { timeout: 240_000 }, () => {
  const LM_FILES = [
    "lmroman10-regular.otf",
    "lmroman10-bold.otf",
    "lmroman10-italic.otf",
    "lmroman10-bolditalic.otf",
    "lmromancaps10-regular.otf",
    "lmromanslant10-regular.otf",
    "lmromandemi10-regular.otf",
    "lmromandunh10-regular.otf",
  ]

  beforeAll(async () => {
    const wasmBytes = readFileSync(WASM_PATH)
    const fontFiles = new Map<string, Buffer>()
    // Production parity: the same files src/lib/typst.ts preloads.
    for (const file of LM_FILES) fontFiles.set(file, readFileSync(resolve(FONTS_DIR, file)))
    for (const url of catalogFontUrls()) {
      const rel = url.replace(/^\/fonts\//, "")
      fontFiles.set(rel, readFileSync(resolve(FONTS_DIR, rel)))
    }
    server = createServer((req, res) => {
      const url = req.url ?? ""
      if (url.endsWith("typst_ts_web_compiler_bg.wasm")) {
        res.writeHead(200, { "content-type": "application/wasm", "content-length": String(wasmBytes.byteLength) })
        res.end(wasmBytes)
      } else if (fontFiles.has(url.replace(/^\/fonts\//, ""))) {
        const data = fontFiles.get(url.replace(/^\/fonts\//, ""))!
        res.writeHead(200, { "content-type": "application/octet-stream", "content-length": String(data.byteLength) })
        res.end(data)
      } else {
        res.writeHead(404)
        res.end()
      }
    })
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", () => r()))
    const base = `http://127.0.0.1:${(server!.address() as any).port}`
    $typst.setCompilerInitOptions({ getModule: () => `${base}/typst_ts_web_compiler_bg.wasm` })
    const allUrls = [...LM_FILES.map((f) => `${base}/fonts/${f}`), ...catalogFontUrls().map((u) => `${base}${u}`)]
    $typst.use(TypstSnippet.preloadFonts(allUrls))
    await $typst.getCompiler()
  })

  it("loads every family and renders with its own glyphs", async () => {
    for (const family of FONT_CATALOG) {
      const outcome = await compileSetText(family.family, `HelloFont ${family.family}`)
      expectNoErrors(outcome)
      expect(pdfHasMagic(outcome.pdf)).toBe(true)
      // The embedded font's PostScript name carries the family name without
      // spaces (e.g. /ABC123+SourceSerif4-Regular); a silently-falling-back
      // family would not appear in the PDF at all.
      const psName = family.family.replace(/\s/g, "")
      expect(rawContains(outcome.pdf, psName), `${family.family} should be embedded`).toBe(true)
    }
  })

  it("distinguishes static faces: bold, italic and bold-italic each render differently", async () => {
    for (const family of FONT_CATALOG) {
      if (fontFacesForFamily(family).length < 4) continue
      const [regular, bold, italic, boldItalic] = await Promise.all([
        compileSource(`#text(font: "${family.family}")[FaceCheck]`),
        compileSource(`#text(font: "${family.family}", weight: "bold")[FaceCheck]`),
        compileSource(`#text(font: "${family.family}", style: "italic")[FaceCheck]`),
        compileSource(`#text(font: "${family.family}", weight: "bold", style: "italic")[FaceCheck]`),
      ])
      const h = (o: CompileOutcome) => hash(o.pdf)
      expect(h(regular), `${family.family}: bold must differ`).not.toBe(h(bold))
      expect(h(regular), `${family.family}: italic must differ`).not.toBe(h(italic))
      expect(h(regular), `${family.family}: bold-italic must differ`).not.toBe(h(boldItalic))
      expect(h(bold), `${family.family}: bold-italic must differ from bold`).not.toBe(h(boldItalic))
      expect(h(italic), `${family.family}: bold-italic must differ from italic`).not.toBe(h(boldItalic))
    }
  })

  it("applies the document font at #set text level", async () => {
    const outcome = await compileSetText("Inter", "DocumentFontCheck")
    expectNoErrors(outcome)
    expect(rawContains(outcome.pdf, "Inter")).toBe(true)
  })

  it("scopes a block-level #set text exactly to its block", async () => {
    const withSet = await compileSource(
      `AAA\n\n#block[\n#set text(size: 100pt, font: "Lora")\nBBB\n]\n\nCCC`,
    )
    const explicitText = await compileSource(
      `AAA\n\n#block[\n#text(size: 100pt, font: "Lora")[BBB]\n]\n\nCCC`,
    )
    const noSet = await compileSource(`AAA\n\n#block[\nBBB\n]\n\nCCC`)
    expectNoErrors(withSet)
    expectNoErrors(explicitText)
    expectNoErrors(noSet)
    expect(hash(withSet.pdf)).toBe(hash(explicitText.pdf))
    expect(hash(explicitText.pdf)).not.toBe(hash(noSet.pdf))
  })

  it("renders a mixed-font document with per-block overrides", async () => {
    // Mirrors renderTemplate's applyBlockFont output for real blocks: a
    // Lora section sandwiched between default-font sections must render
    // Lora only in the middle block (and all three fonts must be embedded).
    const source = [
      `#set text(font: "Latin Modern Roman")`,
      `= First`,
      `Plain default section`,
      ``,
      `#block[`,
      `  #set text(font: "Lora")`,
      `  = Middle`,
      `  Overridden in Lora`,
      `]`,
      ``,
      `#block[`,
      `  #set text(font: "Inter")`,
      `  = Last`,
      `  Sans-serif final section`,
      `]`,
    ].join("\n")
    const outcome = await compileSource(source)
    expectNoErrors(outcome)
    expect(pdfHasMagic(outcome.pdf)).toBe(true)
    // Latin Modern Roman is the doc font and always embedded; the overrides
    // must embed their own subsets too.
    expect(rawContains(outcome.pdf, "Lora-Regular")).toBe(true)
    expect(rawContains(outcome.pdf, "Inter-Regular")).toBe(true)
    expect(rawContains(outcome.pdf, "LMRoman10")).toBe(true)
  })

  it("falls back to the document default for unknown families instead of failing", async () => {
    const outcome = await compileSource(`#set text(font: "TotallyBogusFont")\nFallbackCheck`)
    expectNoErrors(outcome)
    expect(pdfHasMagic(outcome.pdf)).toBe(true)
  })
})
