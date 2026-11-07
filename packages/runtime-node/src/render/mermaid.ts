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

/** How a diagram should look in the document: its font, colors and corners. All colors are #rrggbb. */
export interface MermaidStyle {
  fontFamily: string
  ink: string
  muted: string
  accent: string
  accentSoft: string
  surface: string
  rule: string
  fill: string
  /** Document corner radius in pt; 0 keeps nodes square. */
  radius: number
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
const CACHE_VERSION = 2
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

/** Use a private headless Chromium context for Mermaid's browser-only SVG behavior. */
export class HeadlessMermaidRenderer {
  private browserPromise: Promise<Browser> | undefined
  private bundlePromise: Promise<string> | undefined
  private bundleHashPromise: Promise<string> | undefined
  private readonly timeoutMs: number

  constructor(private readonly options: HeadlessMermaidOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  async render(source: string, theme: unknown, context?: OperationContext, style?: MermaidStyle): Promise<RenderedMermaid> {
    const diagram = source.trim()
    if (!diagram) throw new RuntimeError("INVALID_INPUT", "Mermaid diagram source is empty.")
    if (context?.signal?.aborted) {
      throw new RuntimeError("CANCELLED", "Mermaid rendering was cancelled.", { cause: context.signal.reason })
    }
    const cacheKey = this.options.cacheDirectory ? await this.cacheKey(diagram, themeName(theme), style) : undefined
    if (cacheKey) {
      const cached = await this.readCache(cacheKey)
      if (cached) return cached
    }
    const rendered = await this.renderInBrowser(diagram, theme, context, style)
    // The cache only saves time, so a failed write never fails the render.
    if (cacheKey) await this.writeCache(cacheKey, rendered).catch(() => undefined)
    return rendered
  }

  private async renderInBrowser(diagram: string, theme: unknown, context?: OperationContext, style?: MermaidStyle): Promise<RenderedMermaid> {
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
      const rendered = await awaitWithAbort(page.evaluate(async ({ source: input, theme: inputTheme, id, style: look }) => {
        const mermaid = (globalThis as typeof globalThis & { mermaid?: {
          initialize: (options: Record<string, unknown>) => void
          render: (id: string, text: string) => Promise<{ svg: string }>
        } }).mermaid
        if (!mermaid) throw new Error("Mermaid browser bundle did not initialize.")
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          // A document-themed diagram builds on Mermaid's neutral base theme; an explicit theme choice is kept.
          theme: look ? "base" : inputTheme,
          htmlLabels: false,
          flowchart: { htmlLabels: false, curve: "basis", padding: 14 },
          suppressErrorRendering: true,
          ...(look ? {
            fontFamily: look.fontFamily,
            themeVariables: {
              fontFamily: look.fontFamily, fontSize: "15px",
              background: look.surface, textColor: look.ink, primaryTextColor: look.ink,
              primaryColor: look.accentSoft, primaryBorderColor: look.accent,
              secondaryColor: look.fill, secondaryBorderColor: look.rule, secondaryTextColor: look.ink,
              tertiaryColor: look.surface, tertiaryBorderColor: look.rule, tertiaryTextColor: look.ink,
              lineColor: look.muted, nodeBorder: look.accent, nodeTextColor: look.ink,
              clusterBkg: look.fill, clusterBorder: look.rule, titleColor: look.ink,
              edgeLabelBackground: look.surface, noteBkgColor: look.fill, noteBorderColor: look.rule, noteTextColor: look.ink,
              actorBkg: look.accentSoft, actorBorder: look.accent, actorTextColor: look.ink, actorLineColor: look.rule,
              signalColor: look.muted, signalTextColor: look.ink, labelBoxBkgColor: look.fill, labelBoxBorderColor: look.rule, labelTextColor: look.ink,
              loopTextColor: look.ink, activationBkgColor: look.fill, sequenceNumberColor: look.surface,
            },
          } : {}),
        })
        const { svg } = await mermaid.render(id, input)
        if (!svg.trim()) throw new Error("Mermaid returned empty SVG output.")

        // Work on the diagram in a live document: it measures wrapped labels and resolves styles.
        const holder = document.createElement("div")
        holder.style.cssText = "position:absolute;left:-10000px;top:0;visibility:hidden"
        holder.innerHTML = svg
        document.body.appendChild(holder)
        try {
          const root = holder.querySelector("svg")
          if (!root) throw new Error("Mermaid returned no SVG element.")
          const SVG = "http://www.w3.org/2000/svg"
          // Labels Mermaid set in HTML become plain SVG text, so the diagram stays vector in the document font.
          for (const object of Array.from(root.querySelectorAll("foreignObject"))) {
            const label = object.firstElementChild as HTMLElement | null
            const lines: string[] = []
            let size = 15, color = look?.ink ?? "#333", weight = "400", family = look?.fontFamily ?? "", align = "middle"
            if (label) {
              const computed = getComputedStyle(label)
              size = Number.parseFloat(computed.fontSize) || size
              color = computed.color
              weight = computed.fontWeight
              family = computed.fontFamily || family
              align = computed.textAlign === "left" || computed.textAlign === "start" ? "start" : computed.textAlign === "right" || computed.textAlign === "end" ? "end" : "middle"
              const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT)
              const tops: number[] = []
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                for (const word of (node.textContent ?? "").matchAll(/\S+/g)) {
                  const range = document.createRange()
                  range.setStart(node, word.index ?? 0)
                  range.setEnd(node, (word.index ?? 0) + word[0].length)
                  const top = Math.round(range.getBoundingClientRect().top / 3)
                  if (tops.length && tops[tops.length - 1] === top) lines[lines.length - 1] += ` ${word[0]}`
                  else { tops.push(top); lines.push(word[0]) }
                }
              }
            }
            if (!lines.length) { object.remove(); continue }
            const x = Number.parseFloat(object.getAttribute("x") ?? "0") || 0
            const y = Number.parseFloat(object.getAttribute("y") ?? "0") || 0
            const w = Number.parseFloat(object.getAttribute("width") ?? "0") || 0
            const h = Number.parseFloat(object.getAttribute("height") ?? "0") || 0
            const lineHeight = size * 1.3
            const text = document.createElementNS(SVG, "text")
            text.setAttribute("text-anchor", align)
            text.setAttribute("x", String(align === "middle" ? x + w / 2 : align === "start" ? x : x + w))
            text.setAttribute("font-size", String(size))
            text.setAttribute("fill", color)
            if (family) text.setAttribute("font-family", family)
            if (Number(weight) >= 600) text.setAttribute("font-weight", "700")
            const first = y + h / 2 - ((lines.length - 1) * lineHeight) / 2
            lines.forEach((line, index) => {
              const span = document.createElementNS(SVG, "tspan")
              span.setAttribute("x", text.getAttribute("x")!)
              span.setAttribute("y", String(Math.round((first + index * lineHeight) * 100) / 100))
              span.setAttribute("dominant-baseline", "central")
              span.textContent = line
              text.appendChild(span)
            })
            object.replaceWith(text)
          }
          // Corners follow the document's corner setting.
          if (look) {
            const rx = Math.min(12, look.radius * 1.7)
            for (const rect of Array.from(root.querySelectorAll(".node rect, .cluster rect, rect.actor, .note, rect.label-container"))) {
              const height = Number.parseFloat(rect.getAttribute("height") ?? "0")
              const r = Math.min(rx, height / 3)
              rect.setAttribute("rx", String(r))
              rect.setAttribute("ry", String(r))
            }
          }
          return { svg: new XMLSerializer().serializeToString(root), hasForeignObject: false } as BrowserRenderResult
        } finally {
          holder.remove()
        }
      }, { source: diagram, theme: themeName(theme), id: renderId, style: style ?? null }) as Promise<BrowserRenderResult>, signal)

      if (signal?.aborted) {
        throw cancellationError(signal)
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

  private async cacheKey(diagram: string, theme: string, style?: MermaidStyle): Promise<string> {
    this.bundleHashPromise ??= this.getBundle().then(bundle => createHash("sha256").update(bundle).digest("hex"))
    return createHash("sha256").update(JSON.stringify([CACHE_VERSION, await this.bundleHashPromise, theme, style ?? null, diagram])).digest("hex")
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
