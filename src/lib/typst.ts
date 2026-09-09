import { $typst, TypstSnippet } from "@myriaddreamin/typst.ts/contrib/snippet"
import { CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler"
import { convertLatexToTypstMath } from "./templates/markdown"
import { logger } from "@/lib/client-logger"
import type { SourceMapEntry } from "@/editor/export/typst/types"
import { catalogFontUrlsForFamilies, FONT_CATALOG } from "@/lib/fonts"
import { Analytics } from "@/lib/analytics"
import { useCompileStore, type EngineStatus } from "@/lib/compile-store"
import { CompileError, type TypstDiagnostic } from "./compile-errors"
export { CompileError } from "./compile-errors"
export type { CompileErrorKind, TypstDiagnostic } from "./compile-errors"

// The compiler WASM (~28 MB uncompressed, ~9 MB brotli). The primary CDN plus
// fallbacks serve the same versioned artifact; if one is down or slow the next
// is tried. On desktop/local development the same URLs are used, so first
// compile always needs the network once per version — afterwards the bytes are
// served from Cache Storage.
const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm"
/** Primary CDN plus fallbacks, in the order they are tried. Exported for tests. */
export const WASM_URLS = [
  WASM_URL,
  "https://fastly.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm",
  "https://unpkg.com/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm",
]

/** Cache Storage bucket for downloaded engine bytes (keyed by URL, which is version-pinned). */
export const WASM_CACHE_NAME = "typst-engine-cache-v1"

// Latin Modern Roman (the document default) plus every bundled catalog
// family. Files live in public/fonts; the compiler only knows fonts that
// are preloaded here — anything else silently falls back.
const CORE_FONT_URLS = [
  "/fonts/lmroman10-regular.otf",
  "/fonts/lmroman10-bold.otf",
  "/fonts/lmroman10-italic.otf",
  "/fonts/lmroman10-bolditalic.otf",
  "/fonts/lmromancaps10-regular.otf",
  "/fonts/lmromanslant10-regular.otf",
  "/fonts/lmromandemi10-regular.otf",
  "/fonts/lmromandunh10-regular.otf",
  "/fonts/latinmodern-math.otf",
]
const loadedFontUrls = new Set(CORE_FONT_URLS)

const ENGINE_LOAD_ERROR_MESSAGE = "Couldn't load the PDF engine. Check your connection and try again."
const ENGINE_LOAD_TIMEOUT_MESSAGE = "The PDF engine is still downloading. Please try again in a moment."
const ENGINE_RETRY_DELAY_MS = 250

let ready: Promise<void> | null = null
let initializing: Promise<void> | null = null

let initStartedAt = 0
let initDurationMs = 0
let engineSource: string | null = null
let firstCompileReported = false

function setEngineStatus(status: EngineStatus): void {
  useCompileStore.getState().setEngineStatus(status)
}

function setEngineProgress(progress: number | null): void {
  useCompileStore.getState().setEngineProgress(progress)
}

function connectionInfo(): { effectiveType?: string; downlinkMbps?: number } {
  const connection = (navigator as unknown as { connection?: { effectiveType?: string; downlink?: number } })
    .connection
  const downlink = connection?.downlink
  return {
    effectiveType: connection?.effectiveType,
    downlinkMbps: typeof downlink === "number" && Number.isFinite(downlink) ? downlink : undefined,
  }
}

function reportEngineReady(): void {
  const connection = connectionInfo()
  Analytics.typstEngineReady({
    durationMs: initDurationMs,
    source: engineSource ?? "unknown",
    effectiveType: connection.effectiveType,
    downlinkMbps: connection.downlinkMbps,
  })
}

async function loadCachedWasm(url: string): Promise<Uint8Array | null> {
  try {
    if (typeof caches === "undefined") return null
    const cache = await caches.open(WASM_CACHE_NAME)
    const cached = await cache.match(url)
    if (!cached) return null
    const bytes = new Uint8Array(await cached.arrayBuffer())
    if (bytes.byteLength > 0) {
      return bytes
    }
    void cache.delete(url).catch(() => undefined)
    return null
  } catch (e) {
    logger.warn("Failed to read cached Typst engine", {
      error: e instanceof Error ? e.message : String(e),
    })
    return null
  }
}

function storeCachedWasm(url: string, bytes: Uint8Array): void {
  Promise.resolve()
    .then(async () => {
      if (typeof caches === "undefined" || typeof Response === "undefined") return
      const cache = await caches.open(WASM_CACHE_NAME)
      const body = new Uint8Array(bytes.byteLength)
      body.set(bytes)
      await cache.put(
        url,
        new Response(body, { headers: { "content-type": "application/wasm" } }),
      )
    })
    .catch((e) => {
      logger.warn("Failed to cache Typst engine", {
        error: e instanceof Error ? e.message : String(e),
      })
    })
}

/**
 * Read a fetched engine response, reporting download progress (0–1) to the
 * compile store. Falls back to a plain arrayBuffer read when the body is not
 * a stream or the content length is unknown.
 */
async function readResponseBytes(res: Response): Promise<Uint8Array> {
  const total = Number(res.headers?.get?.("content-length")) || 0
  if (!res.body || !total) {
    return new Uint8Array(await res.arrayBuffer())
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      received += value.byteLength
      setEngineProgress(Math.min(0.99, received / total))
    }
  }
  const bytes = new Uint8Array(received)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

/**
 * Download the engine bytes: Cache Storage first (offline/second-visit fast
 * path), then the CDN chain in order. Never throws raw fetch errors — a
 * total failure is a {@link CompileError} with kind "engine".
 */
async function fetchEngineFromNetwork(): Promise<{ bytes: Uint8Array; url: string; fromCache: boolean }> {
  let lastError: unknown = null
  for (const url of WASM_URLS) {
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const bytes = await readResponseBytes(res)
      if (bytes.byteLength === 0) throw new Error("empty response body")
      storeCachedWasm(url, bytes)
      return { bytes, url, fromCache: false }
    } catch (e) {
      lastError = e
      logger.warn("Typst engine download failed, trying next CDN", {
        url,
        error: e instanceof Error ? e.message : String(e),
      })
    }
  }
  throw lastError ?? new Error("No engine CDN was available")
}

async function fetchEngineBytes(): Promise<{ bytes: Uint8Array; url: string; fromCache: boolean }> {
  for (const url of WASM_URLS) {
    const cached = await loadCachedWasm(url)
    if (cached) return { bytes: cached, url, fromCache: true }
  }

  let lastError: unknown = null
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fetchEngineFromNetwork()
    } catch (e) {
      lastError = e
      if (attempt === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, ENGINE_RETRY_DELAY_MS))
      }
    }
  }

  throw new CompileError(ENGINE_LOAD_ERROR_MESSAGE, {
    kind: "engine",
    details: lastError instanceof Error ? lastError.message : String(lastError),
  })
}

function init(): Promise<void> {
  if (ready) return ready
  if (initializing) return initializing
  initStartedAt = performance.now()
  setEngineStatus("loading")
  setEngineProgress(0)
  initializing = (async () => {
    try {
      const { bytes, url, fromCache } = await fetchEngineBytes()
      $typst.setCompilerInitOptions({
        getModule: () => bytes,
      })
      $typst.use(TypstSnippet.preloadFonts(CORE_FONT_URLS))
      // Fonts are fetched next; their total size is unknown, so drop the
      // percentage while the engine finishes loading.
      setEngineProgress(null)
      await $typst.getCompiler()
      engineSource = fromCache ? `cache:${url}` : url
      initDurationMs = Math.round(performance.now() - initStartedAt)
      setEngineProgress(null)
      setEngineStatus("ready")
      ready = Promise.resolve()
      reportEngineReady()
    } catch (e) {
      initializing = null
      setEngineProgress(null)
      setEngineStatus("idle")
      if (typeof caches !== "undefined") {
        void caches.delete(WASM_CACHE_NAME).catch(() => undefined)
      }
      throw e
    }
  })()
  return initializing
}

/** Worker-only warm-up entrypoint. The worker owns the compiler instance; UI
 * code must call the RPC client rather than importing this runtime directly. */
export async function warmTypstEngine(): Promise<void> {
  await init()
}

export interface CompileResult {
  pdf: Uint8Array<ArrayBuffer>
  diagnostics: TypstDiagnostic[]
  elapsedMs: number
  sourceMap?: SourceMapEntry[]
  initWaitMs: number
  engineWasReady: boolean
}

/**
 * Why a compilation failed. `typst` and `validation` are expected failures
 * caused by document/template content (logged to Axiom + PostHog only);
 * `engine` means the Typst WASM engine itself could not be loaded or was
 * still downloading (network/infra, not content); the remaining kinds
 * indicate bugs on our side (also reported to Sentry).
 */

const COMPILE_TIMEOUT = 30_000

// Budget for a cold engine load (WASM + fonts) when a compile starts before
// the warm-up finished. The in-flight init keeps running in the background
// when this expires, so a retry a moment later is instant.
const ENGINE_LOAD_TIMEOUT_MS = 60_000

/**
 * Ensure the engine is loaded, or reject with a bounded error if a cold load
 * takes too long / fails / is aborted. Returns how long the caller waited on
 * the engine (0 when it was already ready).
 */
async function waitForEngine(
  signal?: AbortSignal
): Promise<{ initWaitMs: number; engineWasReady: boolean }> {
  if (signal?.aborted) {
    throw new DOMException("Compilation aborted", "AbortError")
  }
  const engineWasReady = ready !== null
  const started = performance.now()
  if (engineWasReady) {
    await init()
    return { initWaitMs: 0, engineWasReady }
  }

  let timeoutId: ReturnType<typeof setTimeout> | null = null
  let onAbort: (() => void) | null = null
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        new CompileError(ENGINE_LOAD_TIMEOUT_MESSAGE, {
          kind: "engine",
          elapsedMs: Math.round(performance.now() - started),
          initWaitMs: Math.round(performance.now() - started),
          engineWasReady,
        })
      )
    }, ENGINE_LOAD_TIMEOUT_MS)
  })
  const abortPromise = new Promise<never>((_, reject) => {
    onAbort = () => reject(new DOMException("Compilation aborted", "AbortError"))
    signal?.addEventListener("abort", onAbort)
  })
  const initPromise = init().catch((e: unknown) => {
    const initWaitMs = Math.round(performance.now() - started)
    if (e instanceof CompileError) {
      // Preserve the engine-specific details while attaching the wait time
      // to failures created inside init() (for example, all CDN attempts
      // failing). Without this, those errors report an elapsed wait of 0.
      throw new CompileError(e.message, {
        details: e.details,
        diagnostics: e.diagnostics,
        elapsedMs: Math.max(e.elapsedMs, initWaitMs),
        sourceMap: e.sourceMap,
        kind: e.kind,
        initWaitMs,
        engineWasReady,
      })
    }
    const message = e instanceof Error ? e.message : String(e)
    throw new CompileError(ENGINE_LOAD_ERROR_MESSAGE, {
      kind: "engine",
      details: message,
      elapsedMs: initWaitMs,
      initWaitMs,
      engineWasReady,
    })
  })
  // The load continues in the background even if this compile gives up
  // (timeout or abort); observe its rejection so it never surfaces as an
  // unhandled promise rejection.
  initPromise.catch(() => {})
  try {
    await Promise.race([initPromise, timeoutPromise, abortPromise])
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
    if (onAbort) signal?.removeEventListener("abort", onAbort)
  }
  return { initWaitMs: Math.round(performance.now() - started), engineWasReady }
}

let compileTail: Promise<void> = Promise.resolve()
let inFlightCompile: Promise<unknown> | null = null

async function waitForInFlightCompile(): Promise<void> {
  const pending = inFlightCompile
  inFlightCompile = null
  if (!pending) return
  // Abort only stops the caller waiting for a result; typst-ts does not
  // cancel the underlying WASM operation. Never reset the shared compiler
  // while that operation is still mutating its state.
  await pending.then(() => undefined, () => undefined)
}

/**
 * Serialize work that touches the shared WASM compiler instance. The queue is
 * module-level so every compile path (document compile, equation preview,
 * block export, incremental compile) shares it; each entry runs only after
 * the previous one has finished *and* its wasm compile promise has settled.
 */
export function withCompileLock<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const run = compileTail.then(() => {
    // Preview uses an abort controller for latest-revision-wins scheduling.
    // Do this check at the queue boundary so obsolete work never resets the
    // shared compiler or enters PDF rendering.
    throwIfAborted(signal)
    return fn()
  })
  // The tail must never reject, or the next queued compile would never run.
  compileTail = run
    .then(waitForInFlightCompile, waitForInFlightCompile)
    .then(() => undefined, () => undefined)
  return run
}

/**
 * Register the promise backing a wasm compile call so the next queued compile
 * waits for it to settle before touching the compiler, even if the current
 * compile was aborted.
 */
export function trackInFlightCompile(p: Promise<unknown>): void {
  inFlightCompile = p
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Compilation aborted", "AbortError")
  }
}

async function preloadFontsReferencedBySource(typstSource: string): Promise<void> {
  const requestedFamilies = FONT_CATALOG
    .map((font) => font.family)
    .filter((family) => typstSource.includes(`"${family}"`))
  const requestedUrls = catalogFontUrlsForFamilies(requestedFamilies)
    .filter((url) => !loadedFontUrls.has(url))
  if (requestedUrls.length === 0) return
  // `use()` only accepts providers before the compiler is initialized. Fonts
  // selected after the first compile must be added to the live resolver.
  // Keeping this inside the compile lock also prevents two compiles from
  // racing while the resolver rebuilds its font index.
  try {
    await $typst.setFonts(requestedUrls.map((url) => ({ url, info: {} })))
    for (const url of requestedUrls) loadedFontUrls.add(url)
  } catch (error) {
    logger.warn("Failed to preload document fonts", {
      error: error instanceof Error ? error.message : String(error),
      count: requestedUrls.length,
    })
  }
}

function isAbortError(e: unknown): boolean {
  return e instanceof DOMException && e.name === "AbortError"
}

/**
 * Compile Typst source to a raw artifact. `pdf` yields PDF bytes; `vector`
 * yields the vector IR package that the renderer consumes (SVG/PNG export).
 */
async function compileCore(
  typstSource: string,
  format: CompileFormatEnum,
  images?: Array<{
    id: string
    file?: File
    /** Already-transferred bytes used by the compile worker. */
    buffer?: ArrayBuffer | Uint8Array
    name?: string
  }>,
  signal?: AbortSignal,
  sourceMap?: SourceMapEntry[]
): Promise<CompileResult> {
  // Start the engine load before taking the compile lock so queued compiles
  // share a single download instead of serializing on it.
  const engineWait = waitForEngine(signal)
  // A request can be superseded while it is waiting in the compile queue. In
  // that case the queue rejects without awaiting this already-started promise;
  // attach a handler so cancellation never becomes an unhandled rejection.
  void engineWait.catch(() => undefined)
  return withCompileLock(async () => {
    const { initWaitMs, engineWasReady } = await engineWait
    const errContext = { initWaitMs, engineWasReady }
    throwIfAborted(signal)
    await preloadFontsReferencedBySource(typstSource)

    const compiler = await $typst.getCompiler()
    // Shadow files survive reset() (the two are independent), so clear any
    // left over from earlier compiles while the lock guarantees no one else
    // is using the compiler.
    try {
      await compiler.resetShadow()
    } catch (e) {
      logger.warn("Failed to clear shadow files from a previous compile", {
        error: e instanceof Error ? e.message : String(e),
      })
    }
    await compiler.reset()
    throwIfAborted(signal)

    const destFile = "/tmp/main.typ"
    await compiler.addSource(destFile, typstSource)

    if (images) {
      for (const img of images) {
        throwIfAborted(signal)
        const name = img.file?.name ?? img.name ?? "image.png"
        try {
          const buf = img.buffer
            ? new Uint8Array(img.buffer)
            : img.file
              ? new Uint8Array(await img.file.arrayBuffer())
              : null
          throwIfAborted(signal)
          if (!buf || buf.byteLength === 0) {
            logger.warn("Image buffer is empty, skipping", { id: img.id, name })
            continue
          }
          const ext = name.split(".").pop() || "png"
          await compiler.mapShadow(`/images/${img.id}.${ext}`, buf)
        } catch (e) {
          if (isAbortError(e)) throw e
          logger.warn("Failed to map image to Typst virtual filesystem", {
            id: img.id,
            name,
            error: e instanceof Error ? e.message : String(e),
          })
        }
      }
    }
    throwIfAborted(signal)

    let timeoutId: ReturnType<typeof setTimeout> | null = null
    const startTime = performance.now()
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() =>
        reject(new CompileError("Compilation timed out after 30 seconds", {
          kind: "timeout",
          elapsedMs: Math.round(performance.now() - startTime),
          ...errContext,
        })),
      COMPILE_TIMEOUT)
    })

    let onAbort: (() => void) | null = null
    const abortPromise = new Promise<never>((_, reject) => {
      onAbort = () => reject(new DOMException("Compilation aborted", "AbortError"))
      signal?.addEventListener("abort", onAbort)
    })

    try {
      const compilePromise = compiler.compile({
        mainFilePath: destFile,
        format,
        diagnostics: "full",
      })
      // Track the raw wasm promise so the next queued compile waits for it to
      // settle before touching the compiler, even if this one was aborted.
      trackInFlightCompile(compilePromise)

      const result = await Promise.race([
        compilePromise,
        timeoutPromise,
        abortPromise,
      ]) as any

      const elapsedMs = Math.round(performance.now() - startTime)
      const rawDiagnostics = (result?.diagnostics ?? []) as TypstDiagnostic[]
      const errors = rawDiagnostics.filter((d) => d.severity === "error")

      if (errors.length > 0) {
        const errorDetails = errors.map((d) => {
          const loc = d.range ? ` (${d.range})` : ""
          const pkg = d.package && d.package !== "none" ? `[${d.package}] ` : ""
          return `${pkg}${d.message}${loc}`
        }).join("\n")
        throw new CompileError("Typst compilation failed", {
          details: errorDetails,
          diagnostics: rawDiagnostics,
          elapsedMs,
          sourceMap,
          kind: "typst",
          ...errContext,
        })
      }

      if (!result || !result.result || (result.result as Uint8Array).length === 0) {
        throw new CompileError("Compilation produced no output", {
          elapsedMs,
          sourceMap,
          kind: "no-output",
          ...errContext,
        })
      }

      if (!firstCompileReported) {
        firstCompileReported = true
        Analytics.firstCompile({
          ttfcMs: Math.round(performance.now() - initStartedAt),
          initWaitMs,
          engineWasReady,
        })
      }

      return {
        pdf: result.result as Uint8Array<ArrayBuffer>,
        diagnostics: rawDiagnostics,
        elapsedMs,
        sourceMap,
        initWaitMs,
        engineWasReady,
      }
    } catch (e: unknown) {
      if (isAbortError(e)) {
        throw e
      }
      if (e instanceof CompileError) {
        throw e
      }
      const message = e instanceof Error ? e.message : String(e)
      logger.error("Compile to PDF failed", { error: message })
      throw new CompileError(message, {
        details: e instanceof Error ? e.stack : String(e),
        elapsedMs: Math.round(performance.now() - startTime),
        sourceMap,
        kind: "internal",
        ...errContext,
      })
    } finally {
      if (timeoutId) clearTimeout(timeoutId)
      if (onAbort) signal?.removeEventListener("abort", onAbort)
    }
  }, signal)
}

export async function compileToPdf(
  typstSource: string,
  images?: Array<{
    id: string
    file?: File
    buffer?: ArrayBuffer | Uint8Array
    name?: string
  }>,
  signal?: AbortSignal,
  sourceMap?: SourceMapEntry[]
): Promise<CompileResult> {
  return compileCore(typstSource, CompileFormatEnum.pdf, images, signal, sourceMap)
}

export async function compileEquationPreview(equation: string, isBlock: boolean, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if (!equation.trim()) throw new Error("Empty equation")
  const converted = convertLatexToTypstMath(equation)
  const eq = converted.includes("//") ? `$ ${converted}\n$` : isBlock ? `$ ${converted} $` : `$${converted}$`
  const source = [
    `#set page(width: 400pt, height: 120pt, margin: 12pt)`,
    `#set text(font: "Latin Modern Roman")`,
    `#show math.equation: set text(font: ("New Computer Modern Math", "Latin Modern Math"))`,
    eq,
  ].join("\n")
  const result = await compileToPdf(source, undefined, signal)
  return result.pdf
}
