import type { OperationContext } from "@underleaf/application-core/render"
import { renderMermaidSvg, type MermaidLook } from "@underleaf/document-export/mermaid-svg"
import { RuntimeError } from "../errors"

export interface RenderedMermaid {
  bytes: Uint8Array
  mimeType: "image/svg+xml"
}

/** Diagrams are drawn by Pele in this process: no browser, no DOM. */
export class HeadlessMermaidRenderer {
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

  async close(): Promise<void> {}
}
