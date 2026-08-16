import { $typst, TypstSnippet } from "@myriaddreamin/typst.ts/contrib/snippet"
import { CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler"
import { convertLatexToTypstMath } from "./templates/markdown"
import { logger } from "@/lib/client-logger"
import type { SourceMapEntry } from "@/lib/templates/render"
import { catalogFontUrls } from "@/lib/fonts"

const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm"

// The renderer turns compiled vector artifacts into SVG strings / canvas
// bitmaps. It is a separate lazy WASM module, loaded only on demand (block
// PNG/SVG export) — never on page load.
const RENDERER_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-renderer@0.7.0/pkg/typst_ts_renderer_bg.wasm"

// Latin Modern Roman (the document default) plus every bundled catalog
// family. Files live in public/fonts; the compiler only knows fonts that
// are preloaded here — anything else silently falls back.
const FONT_URLS = ["/fonts/lmroman10-regular.otf", "/fonts/lmroman10-bold.otf", "/fonts/lmroman10-italic.otf", "/fonts/lmroman10-bolditalic.otf", "/fonts/lmromancaps10-regular.otf", "/fonts/lmromanslant10-regular.otf", "/fonts/lmromandemi10-regular.otf", "/fonts/lmromandunh10-regular.otf", ...catalogFontUrls()]

let ready: Promise<void> | null = null
let initializing: Promise<void> | null = null

function init(): Promise<void> {
  if (ready) return ready
  if (initializing) return initializing
  initializing = (async () => {
    try {
      $typst.setCompilerInitOptions({
        getModule: () => WASM_URL,
      })
      $typst.use(TypstSnippet.preloadFonts(FONT_URLS))
      await $typst.getCompiler()
      ready = Promise.resolve()
    } catch (e) {
      initializing = null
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

const isInteraction = (cb: () => void) => {
  const handler = () => {
    cb()
    document.removeEventListener("pointerover", handler)
    document.removeEventListener("touchstart", handler)
  }
  document.addEventListener("pointerover", handler, { once: true })
  document.addEventListener("touchstart", handler, { once: true })
}

export function warmTypst(): void {
  if (ready) return
  isIdle(() => init())
  isInteraction(() => init())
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
}

/**
 * Why a compilation failed. `typst` and `validation` are expected failures
 * caused by document/template content (logged to Axiom + PostHog only), while
 * the remaining kinds indicate bugs on our side (also reported to Sentry).
 */
export type CompileErrorKind = "typst" | "validation" | "timeout" | "no-output" | "internal"

export class CompileError extends Error {
  public readonly kind: CompileErrorKind
  public readonly diagnostics: TypstDiagnostic[]
  public readonly elapsedMs: number
  public readonly sourceMap?: SourceMapEntry[]
  public readonly details?: string

  constructor(
    message: string,
    opts?: {
      details?: string
      diagnostics?: TypstDiagnostic[]
      elapsedMs?: number
      sourceMap?: SourceMapEntry[]
      kind?: CompileErrorKind
    }
  ) {
    super(message)
    this.name = "CompileError"
    this.kind = opts?.kind ?? "internal"
    this.details = opts?.details
    this.diagnostics = opts?.diagnostics ?? []
    this.elapsedMs = opts?.elapsedMs ?? 0
    this.sourceMap = opts?.sourceMap
  }
}

const COMPILE_TIMEOUT = 30_000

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
  await init()
  if (signal?.aborted) {
    throw new DOMException("Compilation aborted", "AbortError")
  }

  const compiler = await $typst.getCompiler()
  await compiler.reset()

  const destFile = `/tmp/${crypto.randomUUID()}.typ`
  await compiler.addSource(destFile, typstSource)

  if (images) {
    for (const img of images) {
      if (!img.file) continue
      try {
        const buf = await img.file.arrayBuffer()
        if (!buf || buf.byteLength === 0) {
          logger.warn("Image buffer is empty, skipping", { id: img.id, name: img.file?.name })
          continue
        }
        const ext = img.file.name.split(".").pop() || "png"
        await compiler.mapShadow(`/images/${img.id}.${ext}`, new Uint8Array(buf))
      } catch (e) {
        logger.warn("Failed to map image to Typst virtual filesystem", {
          id: img.id,
          name: img.file?.name,
          error: e instanceof Error ? e.message : String(e),
        })
      }
    }
  }

  let timeoutId: ReturnType<typeof setTimeout> | null = null
  const startTime = performance.now()
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() =>
      reject(new CompileError("Compilation timed out after 30 seconds", {
        kind: "timeout",
        elapsedMs: Math.round(performance.now() - startTime),
      })),
    COMPILE_TIMEOUT)
  })

  const abortPromise = new Promise<never>((_, reject) => {
    signal?.addEventListener("abort", () => {
      reject(new DOMException("Compilation aborted", "AbortError"))
    })
  })

  try {
    const result = await Promise.race([
      compiler.compile({
        mainFilePath: destFile,
        format,
        diagnostics: "full",
      }),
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
      })
    }

    if (!result || !result.result || (result.result as Uint8Array).length === 0) {
      throw new CompileError("Compilation produced no output", { elapsedMs, sourceMap, kind: "no-output" })
    }

    return {
      pdf: result.result as Uint8Array<ArrayBuffer>,
      diagnostics: rawDiagnostics,
      elapsedMs,
      sourceMap,
    }
  } catch (e: unknown) {
    if (e instanceof DOMException && e.name === "AbortError") {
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
    })
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
  }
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
