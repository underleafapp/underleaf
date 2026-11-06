import { readdir, readFile, stat } from "node:fs/promises"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { gunzipSync } from "node:zlib"
import { RuntimeError } from "../errors"
import { defaultCacheDirectory } from "../cache-directory"
import { standaloneFile, standaloneTypstEngine } from "../standalone"

/**
 * The Typst engine the CLI compiles with: the same WebAssembly build of
 * typst.ts the browser editor uses, so the CLI, MCP server and editor preview
 * produce the same PDF, and the executable carries one Typst instead of two.
 */

const ENGINE_FILE = "typst_ts_web_compiler_bg.wasm"
const FONT_FILE = /\.(otf|ttf|ttc|woff2?)(\.gz)?$/i

async function exists(file: string): Promise<boolean> {
  return stat(file).then(() => true, () => false)
}

/** Path of the compiler's WebAssembly; the executable extracts it to the cache once. */
export async function typstEngineFile(cacheDirectory = defaultCacheDirectory()): Promise<string> {
  const extracted = await standaloneTypstEngine(cacheDirectory)
  if (extracted) return extracted
  const embedded = standaloneFile("editorEngineDirectory")
  if (embedded) return path.join(embedded, ENGINE_FILE)
  return createRequire(import.meta.url).resolve("@myriaddreamin/typst-ts-web-compiler/wasm")
}

/** Read the compiler's WebAssembly from `typstEngineFile()`, inflating a `.gz` copy. */
export async function readTypstEngine(file: string): Promise<Uint8Array> {
  if (await exists(file)) return readFile(file)
  return gunzipSync(await readFile(`${file}.gz`))
}

/**
 * Typst's default fonts (Libertinus Serif, New Computer Modern and its math
 * font, DejaVu Sans Mono), which the WebAssembly build does not embed. The
 * executable and installed CLI ship them for the local editor; a source
 * checkout downloads them once into `.cli-runtime-cache/`.
 */
export async function typstDefaultFontDirectory(): Promise<string> {
  const embedded = standaloneFile("editorTypstAssetsDirectory")
  if (embedded) return embedded
  const installed = fileURLToPath(new URL("./assets/editor/typst-assets/", import.meta.url))
  if (await exists(installed)) return installed
  const repository = fileURLToPath(new URL("../../../../", import.meta.url))
  const script = path.join(repository, "scripts", "typst-web-fonts.mjs")
  if (await exists(script)) {
    // A source checkout: the build script owns the pinned list and checksums.
    const fonts = await import(/* @vite-ignore */ pathToFileURL(script).href) as { ensureTypstWebFonts(cacheDirectory: string): Promise<string> }
    return fonts.ensureTypstWebFonts(path.join(repository, ".cli-runtime-cache"))
  }
  throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Typst's default fonts are missing from this installation. Reinstall Underleaf.")
}

/** Every font file below `directory`, read into memory (inflating `.gz` copies). */
export async function readFontDirectory(directory: string): Promise<Uint8Array[]> {
  const found: Uint8Array[] = []
  const visit = async (current: string): Promise<void> => {
    for (const entry of (await readdir(current, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(current, entry.name)
      if (entry.isDirectory()) await visit(file)
      else if (FONT_FILE.test(entry.name)) {
        const bytes = await readFile(file)
        found.push(entry.name.toLowerCase().endsWith(".gz") ? gunzipSync(bytes) : bytes)
      }
    }
  }
  await visit(directory)
  return found
}

/** `#set document(date: …)` for a Unix timestamp, so the PDF carries that creation date. */
export function documentDatePrelude(creationTimestamp: number): string {
  const date = new Date(creationTimestamp * 1000)
  if (Number.isNaN(date.getTime())) throw new RuntimeError("INVALID_INPUT", "creationTimestamp is not a valid time.")
  return `#set document(date: datetime(year: ${date.getUTCFullYear()}, month: ${date.getUTCMonth() + 1}, day: ${date.getUTCDate()}, hour: ${date.getUTCHours()}, minute: ${date.getUTCMinutes()}, second: ${date.getUTCSeconds()}))\n`
}

/** Count the pages of a PDF Typst wrote (Typst writes page objects uncompressed). */
export function countPdfPages(pdf: Uint8Array): number {
  const text = Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength).toString("latin1")
  return text.match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0
}
