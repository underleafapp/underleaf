import { mermaidSvgToFile, renderMermaid } from "@/lib/mermaid"
import { drawingSvgToFile, renderDrawingSvg } from "@/lib/drawing"
import { throwIfAborted } from "./media-fetch"

export interface RenderedMedia {
  file: File
  ext: string
}

/** Render Mermaid as SVG in the document's look; the labels are native SVG text. */
export async function renderMermaidAsset(source: string, theme: unknown, publishing?: unknown, signal?: AbortSignal): Promise<RenderedMedia> {
  const rendered = await renderMermaid(source, theme, publishing)
  throwIfAborted(signal)
  return { file: mermaidSvgToFile(rendered.svg), ext: "svg" }
}

/** Render a drawing as SVG for print; Chromium draws eraser strokes as SVG masks. */
export async function renderDrawingAsset(strokes: unknown[], ink?: string): Promise<RenderedMedia> {
  const rendered = renderDrawingSvg(strokes, undefined, { ink })
  return { file: drawingSvgToFile(rendered.svg), ext: "svg" }
}
