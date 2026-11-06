import { createRequire } from "node:module"
import { createHash, randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"
import type { Browser, Page } from "playwright"
import type { OperationContext } from "@underleaf/application-core/render"
import { RuntimeError, hasErrorCode } from "../errors"
import { writeAtomicFile } from "../files/io"
import { launchMermaidBrowser } from "./mermaid-browser"
import { readEmbedded, standaloneFile } from "../standalone"

export interface RenderedMermaid {
  bytes: Uint8Array
  mimeType: "image/svg+xml" | "image/png"
}

export interface HeadlessMermaidOptions {
  executablePath?: string
  timeoutMs?: number
  /** Where a headless shell is downloaded when no browser is installed. */
  browsersDirectory?: string
  /** Rendered diagrams keyed by source, theme and Mermaid build; a hit needs no browser. */
  cacheDirectory?: string
}

/** Bump when the rendering pipeline changes output for the same source and bundle. */
const CACHE_VERSION = 1
const CACHE_EXTENSIONS = { "image/svg+xml": "svg", "image/png": "png" } as const

interface BrowserRenderResult {
  svg: string
  hasForeignObject: boolean
  pngDataUrl?: string
}

const DEFAULT_TIMEOUT_MS = 30_000
const require = createRequire(import.meta.url)

function cancellationError(signal: AbortSignal): RuntimeError {
  return new RuntimeError("CANCELLED", "Mermaid rendering was cancelled.", { cause: signal.reason })
}

function awaitWithAbort<T>(
  operation: Promise<T>,
  signal?: AbortSignal,
  cleanupLateValue?: (value: T) => void | Promise<void>,
): Promise<T> {
  const cleanup = (value: T): void => {
    if (!cleanupLateValue) return
    try {
      void Promise.resolve(cleanupLateValue(value)).catch(() => undefined)
    } catch {
      // Cancellation has already won; cleanup failures must not become unhandled rejections.
    }
  }
  if (!signal) return operation
  if (signal.aborted) {
    void operation.then(cleanup, () => undefined)
    return Promise.reject(cancellationError(signal))
  }

  return new Promise<T>((resolve, reject) => {
    let cancelled = false
    const removeListener = (): void => signal.removeEventListener("abort", onAbort)
    const onAbort = (): void => {
      cancelled = true
      reject(cancellationError(signal))
    }
    signal.addEventListener("abort", onAbort, { once: true })
    if (signal.aborted) onAbort()

    void operation.then((value) => {
      removeListener()
      if (cancelled || signal.aborted) {
        cleanup(value)
        if (!cancelled) reject(cancellationError(signal))
        return
      }
      resolve(value)
    }, (error: unknown) => {
      removeListener()
      reject(cancelled || signal.aborted ? cancellationError(signal) : error)
    })
  })
}

function themeName(value: unknown): "default" | "neutral" | "forest" | "dark" {
  return value === "neutral" || value === "forest" || value === "dark" ? value : "default"
}

function decodePngDataUrl(value: string): Uint8Array {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(value)
  if (!match) throw new RuntimeError("RENDER_FAILED", "Mermaid produced an invalid PNG fallback.")
  return Uint8Array.from(Buffer.from(match[1], "base64"))
}

/** Use a private headless Chromium context for Mermaid's browser-only SVG behavior. */
export class HeadlessMermaidRenderer {
  private browserPromise: Promise<Browser> | undefined
  private bundlePromise: Promise<string> | undefined
  private bundleHashPromise: Promise<string> | undefined
  private readonly timeoutMs: number

  constructor(private readonly options: HeadlessMermaidOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  async render(source: string, theme: unknown, context?: OperationContext): Promise<RenderedMermaid> {
    const diagram = source.trim()
    if (!diagram) throw new RuntimeError("INVALID_INPUT", "Mermaid diagram source is empty.")
    if (context?.signal?.aborted) {
      throw new RuntimeError("CANCELLED", "Mermaid rendering was cancelled.", { cause: context.signal.reason })
    }
    const cacheKey = this.options.cacheDirectory ? await this.cacheKey(diagram, themeName(theme)) : undefined
    if (cacheKey) {
      const cached = await this.readCache(cacheKey)
      if (cached) return cached
    }
    const rendered = await this.renderInBrowser(diagram, theme, context)
    // The cache only saves time, so a failed write never fails the render.
    if (cacheKey) await this.writeCache(cacheKey, rendered).catch(() => undefined)
    return rendered
  }

  private async renderInBrowser(diagram: string, theme: unknown, context?: OperationContext): Promise<RenderedMermaid> {
    const signal = context?.signal
    const browser = await awaitWithAbort(this.browser(context), signal)
    const browserContext = await awaitWithAbort(
      browser.newContext({ serviceWorkers: "block" }),
      signal,
      (lateContext) => lateContext.close(),
    )
    let page: Page | undefined
    const abort = (): void => {
      if (page) void page.close().catch(() => undefined)
      void browserContext.close().catch(() => undefined)
    }
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) abort()
    try {
      await awaitWithAbort(browserContext.route("**/*", (route) => route.abort()), signal)
      page = await awaitWithAbort(browserContext.newPage(), signal, (latePage) => latePage.close())
      page.setDefaultTimeout(this.timeoutMs)
      await awaitWithAbort(page.setContent("<!doctype html><html><head></head><body></body></html>"), signal)
      const bundle = await awaitWithAbort(this.getBundle(), signal)
      await awaitWithAbort(page.addScriptTag({ content: bundle }), signal)
      const renderId = `underleaf-${randomUUID().replaceAll("-", "")}`
      const rendered = await awaitWithAbort(page.evaluate(async ({ source: input, theme: inputTheme, id }) => {
        const mermaid = (globalThis as typeof globalThis & { mermaid?: {
          initialize: (options: Record<string, unknown>) => void
          render: (id: string, text: string) => Promise<{ svg: string }>
        } }).mermaid
        if (!mermaid) throw new Error("Mermaid browser bundle did not initialize.")
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: inputTheme,
          htmlLabels: false,
          suppressErrorRendering: true,
        })
        const { svg } = await mermaid.render(id, input)
        if (!svg.trim()) throw new Error("Mermaid returned empty SVG output.")
        const hasForeignObject = /<foreignObject\b/i.test(svg)
        if (!hasForeignObject) return { svg, hasForeignObject }

        const parsed = new DOMParser().parseFromString(svg, "image/svg+xml")
        const viewBox = parsed.documentElement.getAttribute("viewBox")?.trim().split(/[ ,]+/).map(Number)
        const widthAttribute = Number.parseFloat(parsed.documentElement.getAttribute("width") ?? "")
        const heightAttribute = Number.parseFloat(parsed.documentElement.getAttribute("height") ?? "")
        const width = viewBox?.length === 4 && Number.isFinite(viewBox[2]) && viewBox[2] > 0
          ? viewBox[2]
          : Number.isFinite(widthAttribute) && widthAttribute > 0 ? widthAttribute : 800
        const height = viewBox?.length === 4 && Number.isFinite(viewBox[3]) && viewBox[3] > 0
          ? viewBox[3]
          : Number.isFinite(heightAttribute) && heightAttribute > 0 ? heightAttribute : width * 0.75
        const scale = Math.min(1, 2048 / width, 2048 / height, Math.sqrt(16_000_000 / (width * height)))
        const canvas = document.createElement("canvas")
        canvas.width = Math.max(1, Math.round(width * scale))
        canvas.height = Math.max(1, Math.round(height * scale))
        const image = new Image()
        const svgBlob = new Blob([svg], { type: "image/svg+xml" })
        const url = URL.createObjectURL(svgBlob)
        try {
          await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve()
            image.onerror = () => reject(new Error("Could not rasterize Mermaid's HTML labels."))
            image.src = url
          })
          const drawing = canvas.getContext("2d")
          if (!drawing) throw new Error("Headless Chromium did not provide a 2D canvas.")
          drawing.drawImage(image, 0, 0, canvas.width, canvas.height)
          return { svg, hasForeignObject, pngDataUrl: canvas.toDataURL("image/png") }
        } finally {
          URL.revokeObjectURL(url)
        }
      }, { source: diagram, theme: themeName(theme), id: renderId }) as Promise<BrowserRenderResult>, signal)

      if (signal?.aborted) {
        throw cancellationError(signal)
      }
      if (rendered.hasForeignObject) {
        if (!rendered.pngDataUrl) throw new RuntimeError("RENDER_FAILED", "Mermaid HTML labels could not be rasterized.")
        return { bytes: decodePngDataUrl(rendered.pngDataUrl), mimeType: "image/png" }
      }
      return { bytes: new TextEncoder().encode(rendered.svg), mimeType: "image/svg+xml" }
    } catch (error) {
      if (signal?.aborted) {
        throw cancellationError(signal)
      }
      if (error instanceof RuntimeError) throw error
      throw new RuntimeError("RENDER_FAILED", `Mermaid could not render this diagram: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    } finally {
      signal?.removeEventListener("abort", abort)
      await browserContext.close().catch(() => undefined)
    }
  }

  async close(): Promise<void> {
    const browser = await this.browserPromise?.catch(() => undefined)
    this.browserPromise = undefined
    if (browser) await browser.close().catch(() => undefined)
  }

  /** The shared headless Chromium, launched on first use; print PDFs reuse it. */
  browser(context?: OperationContext): Promise<Browser> {
    if (!this.browserPromise) {
      this.browserPromise = launchMermaidBrowser({
        ...(this.options.executablePath ? { executablePath: this.options.executablePath } : {}),
        ...(this.options.browsersDirectory ? { browsersDirectory: this.options.browsersDirectory } : {}),
      }, context).catch((error: unknown) => {
        this.browserPromise = undefined
        if (error instanceof RuntimeError) throw error
        throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Headless Chromium is unavailable for Mermaid rendering.", { cause: error })
      })
    }
    return this.browserPromise
  }

  private async cacheKey(diagram: string, theme: string): Promise<string> {
    this.bundleHashPromise ??= this.getBundle().then(bundle => createHash("sha256").update(bundle).digest("hex"))
    return createHash("sha256").update(JSON.stringify([CACHE_VERSION, await this.bundleHashPromise, theme, diagram])).digest("hex")
  }

  private async readCache(key: string): Promise<RenderedMermaid | undefined> {
    for (const [mimeType, extension] of Object.entries(CACHE_EXTENSIONS) as [RenderedMermaid["mimeType"], string][]) {
      try {
        return { bytes: Uint8Array.from(await readFile(path.join(this.options.cacheDirectory!, `${key}.${extension}`))), mimeType }
      } catch (error) {
        if (!hasErrorCode(error, "ENOENT")) return undefined
      }
    }
    return undefined
  }

  private async writeCache(key: string, rendered: RenderedMermaid): Promise<void> {
    await writeAtomicFile(path.join(this.options.cacheDirectory!, `${key}.${CACHE_EXTENSIONS[rendered.mimeType]}`), rendered.bytes, { overwrite: true })
  }

  private getBundle(): Promise<string> {
    if (!this.bundlePromise) {
      this.bundlePromise = (async () => {
        const embedded = standaloneFile("mermaidBundle")
        return embedded ? (await readEmbedded(embedded)).toString("utf8") : readFile(require.resolve("mermaid/dist/mermaid.min.js"), "utf8")
      })()
        .catch((error: unknown) => {
          this.bundlePromise = undefined
          throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The pinned Mermaid browser bundle is unavailable.", { cause: error })
        })
    }
    return this.bundlePromise
  }
}
