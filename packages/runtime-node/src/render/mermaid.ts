import type { Browser } from "playwright"
import type { OperationContext } from "@underleaf/application-core/render"
import { renderMermaidSvg, type MermaidLook } from "@underleaf/document-export/mermaid-svg"
import { RuntimeError } from "../errors"
import { launchMermaidBrowser } from "./mermaid-browser"

export interface RenderedMermaid {
  bytes: Uint8Array
  mimeType: "image/svg+xml"
}

export interface HeadlessMermaidOptions {
  executablePath?: string
  /** Where a headless shell is downloaded when no browser is installed. */
  browsersDirectory?: string
}

/**
 * Diagrams are drawn by Pele in this process: no browser, no DOM. The class
 * also owns the shared headless Chromium that print PDFs, PNGs and email use,
 * launched only when one of those asks for it.
 */
export class HeadlessMermaidRenderer {
  private browserPromise: Promise<Browser> | undefined

  constructor(private readonly options: HeadlessMermaidOptions = {}) {}

  async render(source: string, theme: unknown, context?: OperationContext, look?: MermaidLook): Promise<RenderedMermaid> {
    const diagram = source.trim()
    if (!diagram) throw new RuntimeError("INVALID_INPUT", "Mermaid diagram source is empty.")
    if (context?.signal?.aborted) {
      throw new RuntimeError("CANCELLED", "Mermaid rendering was cancelled.", { cause: context.signal.reason })
    }
    try {
      const { svg } = renderMermaidSvg(diagram, { theme, ...(look ? { look } : {}) })
      return { bytes: new TextEncoder().encode(svg), mimeType: "image/svg+xml" }
    } catch (error) {
      throw new RuntimeError("RENDER_FAILED", `Mermaid could not render this diagram: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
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
        // Say why: a bare "unavailable" hides install and packaging faults.
        const reason = (error instanceof Error ? error.message : String(error)).split("\n")[0]!.slice(0, 300)
        throw new RuntimeError("CAPABILITY_UNAVAILABLE", `Headless Chromium is unavailable for printing: ${reason}`, { cause: error })
      })
    }
    return this.browserPromise
  }
}
