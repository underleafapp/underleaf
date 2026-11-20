import { containsForeignObject, mermaidSvgToFile, renderMermaid, svgToPngBlob } from "@/lib/mermaid"
import { drawingSvgToFile, renderDrawingSvg } from "@/lib/drawing"
import { throwIfAborted } from "./media-fetch"

export interface RenderedMedia {
  file: File
  ext: string
}

/** Render Mermaid and choose between its SVG and a transparent-PNG fallback. */
export async function renderMermaidAsset(source: string, theme: unknown, signal?: AbortSignal): Promise<RenderedMedia> {
  const rendered = await renderMermaid(source, theme)
  throwIfAborted(signal)
  if (containsForeignObject(rendered.svg)) {
    try {
      const pngBlob = await svgToPngBlob(rendered.svg, { whiteBackground: false })
      return { file: new File([pngBlob], "diagram.png", { type: "image/png" }), ext: "png" }
    } catch {
      throw new Error("The diagram contains HTML labels that could not be converted for PDF export.")
    }
  }
  return { file: mermaidSvgToFile(rendered.svg), ext: "svg" }
}

/** Render a drawing as SVG for print; Chromium draws eraser strokes as SVG masks. */
export async function renderDrawingAsset(strokes: unknown[], ink?: string): Promise<RenderedMedia> {
  const rendered = renderDrawingSvg(strokes, undefined, { ink })
  return { file: drawingSvgToFile(rendered.svg), ext: "svg" }
}
