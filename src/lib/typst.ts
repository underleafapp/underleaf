import { $typst, TypstSnippet } from "@myriaddreamin/typst.ts/contrib/snippet"
import { CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler"
import { convertLatexToTypstMath } from "./templates/markdown"
import { logger } from "@/lib/client-logger"
import type { SourceMapEntry } from "@/lib/templates/render"
import { catalogFontUrlsForFamilies, FONT_CATALOG } from "@/lib/fonts"
import { Analytics } from "@/lib/analytics"
import { useCompileStore, type EngineStatus } from "@/lib/compile-store"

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

// The renderer turns compiled vector artifacts into SVG strings / canvas
// bitmaps. It is a separate lazy WASM module, loaded only on demand (block
// PNG/SVG export) — never on page load.
const RENDERER_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-renderer@0.7.0/pkg/typst_ts_renderer_bg.wasm"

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
let warmStartedAt = 0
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
    return bytes.byteLength > 0 ? bytes : null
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
      throw e
    }
  })()
  return initializing
}

let rendererReady: Promise<void> | null = null
let rendererInitializing: Promise<void> | null = null

function initRenderer(): Promise<void> {
  if (rendererReady) return rendererReady
  if (rendererInitializing) return rendererInitializing
  rendererInitializing = (async () => {
    try {
      $typst.setRendererInitOptions({
        getModule: () => RENDERER_WASM_URL,
      })
      await $typst.getRenderer()
      rendererReady = Promise.resolve()
    } catch (e) {
      rendererInitializing = null
      throw e
    }
  })()
  return rendererInitializing
}

const isIdle = (cb: () => void) =>
  "requestIdleCallback" in window
    ? requestIdleCallback(cb, { timeout: 2000 })
    : setTimeout(cb, 1000)

// First interaction of any kind starts the warm-up: hovering/touching the
// page, but also pressing a key or the mouse — a keyboard-first user can type
// before ever moving the pointer.
const isInteraction = (cb: () => void) => {
  const handler = () => {
    cb()
    document.removeEventListener("pointerover", handler)
    document.removeEventListener("touchstart", handler)
    document.removeEventListener("keydown", handler)
    document.removeEventListener("mousedown", handler)
  }
  document.addEventListener("pointerover", handler, { once: true })
  document.addEventListener("touchstart", handler, { once: true })
  document.addEventListener("keydown", handler, { once: true })
  document.addEventListener("mousedown", handler, { once: true })
}

export function warmTypst(): void {
  if (ready) return
  if (!warmStartedAt) warmStartedAt = performance.now()
  isIdle(() => {
    init().catch(() => {})
  })
  isInteraction(() => {
    init().catch(() => {})
  })
}

export interface TypstDiagnostic {
  severity: "error" | "warning" | "info"
  message: string
  range?: string
  package?: string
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
export type CompileErrorKind = "typst" | "validation" | "timeout" | "no-output" | "internal" | "engine"

export class CompileError extends Error {
  public readonly kind: CompileErrorKind
  public readonly diagnostics: TypstDiagnostic[]
  public readonly elapsedMs: number
  public readonly sourceMap?: SourceMapEntry[]
  public readonly details?: string
  public readonly initWaitMs?: number
  public readonly engineWasReady?: boolean

  constructor(
    message: string,
    opts?: {
      details?: string
      diagnostics?: TypstDiagnostic[]
      elapsedMs?: number
      sourceMap?: SourceMapEntry[]
      kind?: CompileErrorKind
      initWaitMs?: number
      engineWasReady?: boolean
    }
  ) {
    super(message)
    this.name = "CompileError"
    this.kind = opts?.kind ?? "internal"
    this.details = opts?.details
    this.diagnostics = opts?.diagnostics ?? []
    this.elapsedMs = opts?.elapsedMs ?? 0
    this.sourceMap = opts?.sourceMap
    this.initWaitMs = opts?.initWaitMs
    this.engineWasReady = opts?.engineWasReady
  }
}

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

// Upper bound for waiting on a previous compile's wasm promise to settle
// before the next compile starts. The compiler is a single shared instance,
// so every compile path is serialized on a module-level queue and the next
// compile drains the previous one first — otherwise interleaved
// reset()/addSource()/mapShadow() calls corrupt each other (e.g. an equation
// preview racing a document compile). A compile that has not settled after
// this long is stuck in an internal await; we proceed and let the next
// compile's reset() recover.
const COMPILE_SETTLE_TIMEOUT = 10_000

let compileTail: Promise<void> = Promise.resolve()
let inFlightCompile: Promise<unknown> | null = null

async function waitForInFlightCompile(): Promise<void> {
  const pending = inFlightCompile
  inFlightCompile = null
  if (!pending) return
  let cap: ReturnType<typeof setTimeout> | null = null
  const settled = await Promise.race([
    pending.then(
      () => true,
      () => true,
    ),
    new Promise<false>((resolve) => {
      cap = setTimeout(() => resolve(false), COMPILE_SETTLE_TIMEOUT)
    }),
  ])
  if (cap) clearTimeout(cap)
  if (!settled) {
    logger.warn("Previous compilation did not settle; proceeding with a fresh compiler reset")
  }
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
 * The raw wasm-bindgen compiler behind the typst.ts driver. The incremental
 * compile path needs `create_incr_server` / `snapshot` / `incr_compile`,
 * which the high-level driver wraps behind a server that is freed after each
 * callback — not usable for a long-lived preview session. Keep the cast in
 * one place; pinned to typst-ts 0.7.0.
 */
export async function getTypstCompilerDriver(): Promise<any> {
  await init()
  return $typst.getCompiler()
}

export async function getRawCompiler(): Promise<any> {
  const driver = await getTypstCompilerDriver()
  return (driver as any).compiler
}

/**
 * Compile Typst source to a raw artifact. `pdf` yields PDF bytes; `vector`
 * yields the vector IR package that the renderer consumes (SVG/PNG export).
 */
async function compileCore(
  typstSource: string,
  format: CompileFormatEnum,
  images?: Array<{ id: string; file: File }>,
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

    const destFile = `/tmp/${crypto.randomUUID()}.typ`
    await compiler.addSource(destFile, typstSource)

    if (images) {
      for (const img of images) {
        throwIfAborted(signal)
        if (!img.file) continue
        try {
          const buf = await img.file.arrayBuffer()
          throwIfAborted(signal)
          if (!buf || buf.byteLength === 0) {
            logger.warn("Image buffer is empty, skipping", { id: img.id, name: img.file?.name })
            continue
          }
          const ext = img.file.name.split(".").pop() || "png"
          await compiler.mapShadow(`/images/${img.id}.${ext}`, new Uint8Array(buf))
        } catch (e) {
          if (isAbortError(e)) throw e
          logger.warn("Failed to map image to Typst virtual filesystem", {
            id: img.id,
            name: img.file?.name,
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
          ttfcMs: Math.round(performance.now() - (warmStartedAt || initStartedAt)),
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
  images?: Array<{ id: string; file: File }>,
  signal?: AbortSignal,
  sourceMap?: SourceMapEntry[]
): Promise<CompileResult> {
  return compileCore(typstSource, CompileFormatEnum.pdf, images, signal, sourceMap)
}

/**
 * Compile to the vector IR package. The bytes are opaque to the caller;
 * feed them to {@link renderVectorToSvg} or {@link renderVectorToPngBlob}.
 */
export async function compileVector(
  typstSource: string,
  images?: Array<{ id: string; file: File }>,
  signal?: AbortSignal,
  sourceMap?: SourceMapEntry[]
): Promise<CompileResult> {
  return compileCore(typstSource, CompileFormatEnum.vector, images, signal, sourceMap)
}

async function getRenderer(): Promise<any> {
  await initRenderer()
  return $typst.getRenderer()
}

/**
 * Render a compiled vector artifact to an SVG string. The output is the
 * renderer's page window (one `<svg>` per page, plus defs/css); callers
 * should clean it up with {@link cleanTypstSvg} before downloading.
 */
export async function renderVectorToSvg(artifact: Uint8Array): Promise<string> {
  const renderer = await getRenderer()
  return renderer.renderSvg({
    format: "vector",
    artifactContent: artifact,
    data_selection: { body: true, defs: true, css: true, js: false },
  }) as Promise<string>
}

export interface RenderVectorToPngOptions {
  /** Pixels per Typst point; 2 gives a crisp 2x bitmap. Default 2. */
  scale?: number
  /** 6-digit hex background (`#rrggbb`); omit for transparent. */
  backgroundColor?: string
}

const MAX_CANVAS_AREA = 36_000_000
const MAX_CANVAS_DIM = 16_000

/**
 * Render a compiled vector artifact's first page to a PNG blob. The
 * renderer sizes the canvas from the page layout, so tall blocks are
 * handled; if the result exceeds browser canvas limits the render is
 * retried at scale 1.
 */
export async function renderVectorToPngBlob(
  artifact: Uint8Array,
  opts: RenderVectorToPngOptions = {}
): Promise<Blob> {
  const renderer = await getRenderer()
  const renderAt = async (scale: number): Promise<Blob> => {
    const canvas = document.createElement("canvas")
    await renderer.renderCanvas({
      format: "vector",
      artifactContent: artifact,
      canvas,
      pageOffset: 0,
      pixelPerPt: scale,
      ...(opts.backgroundColor ? { backgroundColor: opts.backgroundColor } : {}),
    })
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new CompileError("PNG render produced no output", { kind: "internal" }))
      }, "image/png")
    })
  }

  const scale = opts.scale ?? 2
  let blob = await renderAt(scale)
  const img = await blobToImage(blob)
  const area = img.width * img.height
  const tooBig = area > MAX_CANVAS_AREA || img.width > MAX_CANVAS_DIM || img.height > MAX_CANVAS_DIM
  if (tooBig && scale > 1) {
    blob = await renderAt(1)
  }
  return blob
}

function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new CompileError("Failed to read rendered PNG dimensions", { kind: "internal" }))
    }
    img.src = url
  })
}

/**
 * Strip renderer chrome (scripts, event handlers) from a Typst SVG window
 * so the result is a self-contained single-page SVG.
 */
export function cleanTypstSvg(svg: string): string {
  try {
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
    const root = doc.documentElement
    if (!root || root.nodeName.toLowerCase() !== "svg") throw new Error("not an svg document")
    for (const node of Array.from(root.querySelectorAll("script"))) node.remove()
    for (const attr of Array.from(root.attributes)) {
      if (/^on/i.test(attr.name)) root.removeAttribute(attr.name)
    }
    return new XMLSerializer().serializeToString(root)
  } catch {
    return svg.replace(/<script[\s\S]*?<\/script>/gi, "")
  }
}

export async function compileEquationPreview(equation: string, isBlock: boolean): Promise<Uint8Array<ArrayBuffer>> {
  if (!equation.trim()) throw new Error("Empty equation")
  const converted = convertLatexToTypstMath(equation)
  const source = `#set page(width: 400pt, height: 120pt, margin: 12pt)\n${isBlock ? `$ ${converted} $` : `$${converted}$`}`
  const result = await compileToPdf(source)
  return result.pdf
}
