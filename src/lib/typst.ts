import { $typst, TypstSnippet } from "@myriaddreamin/typst.ts/contrib/snippet"
import { CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler"
import { convertLatexToTypstMath } from "./templates/markdown"
import { logger } from "@/lib/client-logger"
import type { SourceMapEntry } from "@/lib/templates/render"
import { catalogFontUrls } from "@/lib/fonts"

const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm"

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

export async function compileToPdf(
  typstSource: string,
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
        format: CompileFormatEnum.pdf,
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

export async function compileEquationPreview(equation: string, isBlock: boolean): Promise<Uint8Array<ArrayBuffer>> {
  if (!equation.trim()) throw new Error("Empty equation")
  const converted = convertLatexToTypstMath(equation)
  const source = `#set page(width: 400pt, height: 120pt, margin: 12pt)\n${isBlock ? `$ ${converted} $` : `$${converted}$`}`
  const result = await compileToPdf(source)
  return result.pdf
}
