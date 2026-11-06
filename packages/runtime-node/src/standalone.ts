import { createHash, randomUUID } from "node:crypto"
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { gunzipSync } from "node:zlib"

/**
 * Support for the single-file `bun build --compile` executable.
 *
 * A compiled binary has no `node_modules` and no worker scripts on disk, so it
 * re-executes itself for each worker role (selected through an environment
 * variable) and carries its fonts embedded, extracting them to the cache the
 * first time a render needs a real directory for the native Typst compiler.
 */
export const STANDALONE_ROLE_ENV = "UNDERLEAF_STANDALONE_ROLE"

export const STANDALONE_ROLES = [
  "compiler-worker", "job-worker", "docx-worker", "pdf-worker", "html-worker", "image-worker",
  // Playwright's headless-shell installer and the download child it forks.
  "playwright-install", "playwright-download",
] as const
export type StandaloneRole = typeof STANDALONE_ROLES[number]

export interface StandaloneAssets {
  /** Identifies this build's embedded files; extraction directories are keyed by it. */
  version: string
  /**
   * Font catalog paths relative to `public/fonts`, mapped to their embedded file paths.
   * Here and in `nativeFiles` and `mermaidBundle`, an embedded path ending in
   * `.gz` (where the key does not) is stored gzip-compressed.
   */
  fonts: Readonly<Record<string, string>>
  /** Embedded `mermaid/dist/mermaid.min.js`, injected into the diagram browser. */
  mermaidBundle?: string
  /** Embedded `pagedjs/dist/paged.min.js`, which paginates the HTML print engine's pages. */
  pagedBundle?: string
  /** Embedded `playwright-core/browsers.json`, which pins the headless shell revision. */
  playwrightBrowsers?: string
  /** Embedded directory holding `eng.traineddata.gz` for OCR. */
  ocrLanguageDirectory?: string
  /** Embedded Tesseract worker-thread script. */
  ocrWorker?: string
  /** Embedded web editor build (Vite `dist/`) that `underleaf open` serves. */
  editorDirectory?: string
  /** Embedded directory holding the Typst compiler WASM: the CLI compiles with it and the local editor serves it. */
  editorEngineDirectory?: string
  /** Embedded directory holding Typst's default fonts, for the CLI compiler and the local editor. */
  editorTypstAssetsDirectory?: string
  /** The embedded Typst compiler WASM (possibly `.gz`); extracted once so each compile skips inflating it. */
  typstEngine?: string
  /** Every embedded editor file; listed so the bundler keeps them. They are served by directory. */
  editorFiles?: readonly string[]
  /** Native libraries that must load from disk, keyed by their path below the extraction directory. */
  nativeFiles?: Readonly<Record<string, string>>
  /** The sharp addon's path within `nativeFiles`. */
  sharpNative?: string
}

export type StandaloneFile =
  | "mermaidBundle" | "pagedBundle" | "playwrightBrowsers" | "ocrLanguageDirectory" | "ocrWorker"
  | "editorDirectory" | "editorEngineDirectory" | "editorTypstAssetsDirectory"

/** Path of an embedded file inside the standalone executable, or undefined outside it. */
export function standaloneFile(name: StandaloneFile): string | undefined {
  return registered?.[name]
}

let registered: StandaloneAssets | undefined

function bunMain(): string | undefined {
  const bun = (globalThis as { Bun?: { main?: unknown } }).Bun
  return typeof bun?.main === "string" ? bun.main : undefined
}

/** True inside an executable produced by `bun build --compile`. */
export function isStandaloneBinary(): boolean {
  const main = bunMain()
  return main !== undefined && (main.startsWith("/$bunfs/") || /^[A-Za-z]:[\\/]~BUN[\\/]/.test(main))
}

/** The module a `worker_threads` Worker loads to re-enter the compiled executable. */
export function standaloneThreadEntry(): string {
  const main = bunMain()
  if (!main || !isStandaloneBinary()) throw new Error("Not running inside the standalone executable.")
  return main
}

/** Environment for a worker that re-enters the compiled executable in `role`. */
export function standaloneWorkerEnvironment(role: StandaloneRole, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...base, [STANDALONE_ROLE_ENV]: role }
}

/** Read and clear the worker role so processes this worker starts do not inherit it. */
export function takeStandaloneRole(): StandaloneRole | undefined {
  const value = process.env[STANDALONE_ROLE_ENV]
  delete process.env[STANDALONE_ROLE_ENV]
  if (value === undefined) return undefined
  if (!(STANDALONE_ROLES as readonly string[]).includes(value)) throw new Error(`Unknown Underleaf worker role '${value}'.`)
  return value as StandaloneRole
}

export function registerStandaloneAssets(assets: StandaloneAssets): void {
  registered = assets
  extractions.clear()
}

export function hasStandaloneFonts(): boolean {
  return registered !== undefined && Object.keys(registered.fonts).length > 0
}

/**
 * Extract the embedded font catalog once per build into `cacheDirectory` and
 * return its directory; native Typst reads fonts from disk.
 */
export async function standaloneFontDirectory(cacheDirectory: string): Promise<string> {
  return path.join(await extractedRoot(cacheDirectory), "fonts")
}

/**
 * Extract the embedded sharp addon and its libvips libraries, then point the
 * bundled sharp loader at them. Shared libraries cannot load from inside the
 * executable, and the addon finds libvips through a relative rpath.
 */
export async function prepareStandaloneSharp(cacheDirectory: string): Promise<void> {
  const entry = registered?.sharpNative
  if (!entry) return
  const native = path.join(await extractedRoot(cacheDirectory), "native", ...safeParts(entry))
  ;(globalThis as Record<symbol, unknown>)[Symbol.for("underleaf.sharp-native")] = native
}

/** The Typst compiler WASM, extracted (and inflated) once per build into `cacheDirectory`. */
export async function standaloneTypstEngine(cacheDirectory: string): Promise<string | undefined> {
  if (!registered?.typstEngine) return undefined
  return path.join(await extractedRoot(cacheDirectory), "engine", "typst_ts_web_compiler_bg.wasm")
}

const extractions = new Map<string, Promise<string>>()

/** Extract every embedded file once per build; later calls only check a completion marker. */
function extractedRoot(cacheDirectory: string): Promise<string> {
  const assets = registered
  if (!assets) return Promise.reject(new Error("The standalone executable has no embedded files."))
  const key = path.resolve(cacheDirectory)
  let pending = extractions.get(key)
  if (!pending) {
    pending = extractAll(assets, key).catch((error: unknown) => {
      extractions.delete(key)
      throw error
    })
    extractions.set(key, pending)
  }
  return pending
}

function safeParts(relative: string): string[] {
  const parts = relative.split("/")
  if (parts.some(part => part === "" || part === "." || part === "..")) throw new Error(`Invalid embedded file path '${relative}'.`)
  return parts
}

async function extractAll(assets: StandaloneAssets, cacheDirectory: string): Promise<string> {
  const files: Array<[string, string]> = [
    ...Object.entries(assets.fonts).map(([relative, embedded]): [string, string] => [`fonts/${relative}`, embedded]),
    ...Object.entries(assets.nativeFiles ?? {}).map(([relative, embedded]): [string, string] => [`native/${relative}`, embedded]),
    ...(assets.typstEngine ? [["engine/typst_ts_web_compiler_bg.wasm", assets.typstEngine] as [string, string]] : []),
  ]
  const key = createHash("sha256").update(assets.version).update("\0").update(files.map(([relative]) => relative).sort().join("\0")).digest("hex").slice(0, 16)
  const parent = path.join(cacheDirectory, "standalone")
  const root = path.join(parent, key)
  const marker = path.join(root, "complete")
  try {
    await access(marker)
    return root
  } catch { /* Extract below. */ }

  // Extract beside the final directory and rename it into place, so a
  // concurrent process never sees a partial copy.
  const staging = path.join(parent, `.${key}.${randomUUID()}`)
  try {
    for (const [relative, embedded] of files) {
      const destination = path.join(staging, ...safeParts(relative))
      await mkdir(path.dirname(destination), { recursive: true })
      await writeFile(destination, await readEmbedded(embedded, relative), { mode: 0o755 })
    }
    await writeFile(path.join(staging, "complete"), `${assets.version}\n`)
    try {
      await rename(staging, root)
    } catch (error) {
      // Another process finished first; its copy is identical.
      await access(marker).catch(() => { throw error })
    }
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }
  return root
}

/** Read an embedded file, inflating it when the build stored it gzip-compressed. */
export async function readEmbedded(embedded: string, name = ""): Promise<Buffer> {
  const bytes = await readFile(embedded)
  return embedded.endsWith(".gz") && !name.endsWith(".gz") ? gunzipSync(bytes) : bytes
}
