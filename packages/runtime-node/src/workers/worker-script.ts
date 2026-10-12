import { createHash, randomUUID } from "node:crypto"
import { access, mkdir, rename, rm, writeFile } from "node:fs/promises"
import { dirname, extname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { checkAbort } from "../errors"

const SOURCE_WORKER_EXTERNALS = [
  "@myriaddreamin/typst-ts-node-compiler",
  "@napi-rs/canvas",
  "@napi-rs/keyring",
  "@tesseract.js-data/eng",
  "heic-decode",
  "libheif-js",
  "mermaid",
  "pdfjs-dist",
  "playwright",
  "sharp",
  "tesseract.js",
  "ws",
]

const PROJECT_ROOT = resolve(import.meta.dirname, "../../../../")
const CACHE_DIRECTORY = join(PROJECT_ROOT, "node_modules", ".cache", "underleaf-runtime-workers")
const BANNER = 'import { createRequire as __underleafCreateRequire } from "node:module"; const require = __underleafCreateRequire(import.meta.url);'

export type NodeWorkerName = "compiler-worker" | "docx-worker" | "pdf-worker" | "html-worker" | "image-worker"

/**
 * Resolve a worker entrypoint for either a packaged Node runtime or source execution.
 * Source-mode workers are bundled into a fingerprinted cache so Node does not need
 * nonstandard TypeScript or extensionless-import loaders.
 */
export async function resolveNodeWorkerScript(name: NodeWorkerName, sourceUrl: URL, signal?: AbortSignal): Promise<string> {
  checkAbort(signal)
  const sourcePath = fileURLToPath(sourceUrl)
  if (extname(sourcePath) !== ".ts") return sourcePath

  const esbuild = await import("esbuild")
  const result = await esbuild.build({
    absWorkingDir: PROJECT_ROOT,
    entryPoints: [sourcePath],
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
    target: "node24",
    external: SOURCE_WORKER_EXTERNALS,
    banner: { js: BANNER },
  })
  checkAbort(signal)
  const output = result.outputFiles[0]
  if (!output) throw new Error(`esbuild did not emit the ${name} worker.`)
  const fingerprint = createHash("sha256")
    .update(name)
    .update("\0node24\0esm\0")
    .update(SOURCE_WORKER_EXTERNALS.join("\0"))
    .update(output.contents)
    .digest("hex")
    .slice(0, 32)
  const workerPath = join(CACHE_DIRECTORY, `${name}-${fingerprint}.mjs`)
  try {
    await access(workerPath)
    return workerPath
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error
    // Only a missing cache entry is rebuilt; permission failures remain visible.
  }

  await mkdir(dirname(workerPath), { recursive: true })
  const temporaryPath = `${workerPath}.${randomUUID()}.tmp`
  try {
    checkAbort(signal)
    await writeFile(temporaryPath, output.contents, { flag: "wx" })
    await rename(temporaryPath, workerPath)
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined)
    try {
      await access(workerPath)
    } catch {
      throw error
    }
  }
  return workerPath
}
