import type { Value } from "platejs"
import { resolveTheme } from "@underleaf/document-core/theme"
import { normalizeChartData } from "@underleaf/document-export/chart-model"
import { chartHasData, chartThemeOf, renderChartSvg } from "@underleaf/document-export/chart-svg"
import { renderPlotSvg } from "@underleaf/document-export/function-plot-svg"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "@underleaf/document-export/fonts"
import type { PublishingSettings } from "@underleaf/document-core/schema"
import { stripTransientEditorNodes } from "@/editor/document/document-persistence-utils"
import { resolvePlateMedia } from "@/editor/export/media/media"
import type { PrintViewOptions } from "./print-view"

/**
 * What the desktop app's Typst engine needs to print a document
 * (`crates/underleaf-typst`): the document itself, with images inlined as data
 * URLs, and every figure the engine cannot draw (Mermaid, drawings, charts,
 * graphs) rendered here as SVG, keyed by node id.
 */
export interface TypstPrintRequest {
  title: string
  document: { title: string; content: unknown[]; publishing: Partial<PublishingSettings>; variables: unknown[] }
  figures: Record<string, string>
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Could not read media"))
    reader.readAsDataURL(file)
  })
}

function walk(value: unknown, visit: (node: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) { value.forEach((child) => walk(child, visit)); return }
  if (!value || typeof value !== "object") return
  const node = value as Record<string, unknown>
  visit(node)
  if (Array.isArray(node.children)) walk(node.children, visit)
}

function withImages(value: unknown, urls: ReadonlyMap<string, string>): unknown {
  if (Array.isArray(value)) return value.map((child) => withImages(child, urls))
  if (!value || typeof value !== "object") return value
  const node = value as Record<string, unknown>
  const children = Array.isArray(node.children) ? node.children.map((child) => withImages(child, urls)) : node.children
  const url = node.type === "img" && typeof node.id === "string" ? urls.get(node.id) : undefined
  return { ...node, ...(url ? { url } : {}), ...(Array.isArray(children) ? { children } : {}) }
}

export async function buildTypstPrintRequest(value: Value, options: PrintViewOptions, signal?: AbortSignal): Promise<TypstPrintRequest> {
  const content = stripTransientEditorNodes(value) as Value
  const publishing = options.publishing ?? {}
  const { assetManifest } = await resolvePlateMedia(content, publishing, signal)
  const images = new Map<string, string>()
  const figures: Record<string, string> = {}
  const types = new Map<string, string>()
  walk(content, (node) => { if (typeof node.id === "string" && typeof node.type === "string") types.set(node.id, node.type) })
  await Promise.all(Array.from(assetManifest.byNodeId, async ([nodeId, asset]) => {
    if (types.get(nodeId) === "img") images.set(nodeId, await readAsDataUrl(asset.file))
    else figures[nodeId] = asset.ext === "svg" ? await asset.file.text() : await readAsDataUrl(asset.file)
  }))
  if (signal?.aborted) throw new DOMException("Print aborted", "AbortError")
  const theme = resolveTheme(publishing)
  const look = { fontFamily: resolveFontFamily(theme.bodyFamily) ?? DEFAULT_FONT_FAMILY, theme: chartThemeOf(theme) }
  walk(content, (node) => {
    if (typeof node.id !== "string") return
    if (node.type === "barchart" && chartHasData(normalizeChartData(node))) figures[node.id] = renderChartSvg(node, look).svg
    if (node.type === "plot") figures[node.id] = renderPlotSvg(node, look).svg
  })
  return {
    title: options.title,
    document: { title: options.title, content: withImages(content, images) as unknown[], publishing, variables: [...(options.variables ?? [])] },
    figures,
  }
}
