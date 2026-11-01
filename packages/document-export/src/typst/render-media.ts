import type { TElement } from "platejs"
import { addDiagnostic, alignContent, captionText, hasConfiguredValue, visibleFallback } from "./render-common"
import type { ImageNode } from "./node-types"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"
import { getContentArea } from "./settings"
import { referenceLabel } from "./render-references"

function renderFigureImage(path: string, width: string, caption: string, align: unknown, ctx: TypstRenderContext, label = "", blockId = ""): string {
  const publishing = ctx.options.publishing
  const area = getContentArea({ ...publishing, paperSize: publishing?.paperSize?.toLowerCase() })
  const maximum = Math.max(1, area.height - (caption ? 20 : 5))
  // Relative image widths must be measured inside the actual layout width.
  // Measuring in Typst's default infinite space misses oversized SVGs.
  // An explicit width wider than the column overflows it: report the block.
  const probe = blockId ? `; if measure(shown).width > size.width + 0.5pt { ul-probe("${typstWriter.string(blockId)}", "overflow:image") }` : ""
  const image = `#context layout(size => { let pic = image("${typstWriter.mediaPath(path)}", width: ${width}); let shown = if measure(pic, width: size.width).height > ${maximum}mm { image("${typstWriter.mediaPath(path)}", width: ${width}, height: ${maximum}mm, fit: "contain") } else { pic }; shown${probe} })`
  // A referenced image must be a numbered figure even without a caption.
  const body = caption || label
    ? `#figure(\n  ${image.slice(1)},\n${caption ? `  caption: [${caption}],\n` : ""}  supplement: [Figure],\n)${label}`
    : image
  return alignContent(body, align)
}

export function renderImage(node: TElement, ctx: TypstRenderContext): string {
  const record = node as ImageNode
  const url = typeof record.url === "string" ? record.url : typeof record.imageUrl === "string" ? record.imageUrl : ""
  const safeUrl = typstWriter.url(url)
  if (url.trim() && !safeUrl) addDiagnostic(ctx, "Unsafe image URL was replaced with a visible fallback.")
  const nodeId = typeof record.id === "string" ? record.id : ""
  const asset = nodeId ? ctx.assets?.get(nodeId) : undefined
  const path = asset ? `/images/${asset.id}.${asset.ext}` : safeUrl
  if (!path) return visibleFallback(node, ctx, "Image unavailable")
  if (hasConfiguredValue(record.width) && typstWriter.length(record.width) === "100%") addDiagnostic(ctx, "Invalid image width was ignored.")
  return renderFigureImage(path, typstWriter.length(typeof record.width === 'number' ? `${record.width * 0.75}pt` : record.width), captionText(record.caption, ctx), record.align, ctx, referenceLabel(node, ctx), nodeId)
}

export function renderPreparedImage(node: TElement, ctx: TypstRenderContext, kind: string): string {
  const record = node as ImageNode
  const nodeId = typeof record.id === "string" ? record.id : ""
  const asset = nodeId ? ctx.assets?.get(nodeId) : undefined
  if (asset) {
    if (hasConfiguredValue(record.width) && typstWriter.length(record.width) === "100%") addDiagnostic(ctx, `Invalid ${kind.toLowerCase()} width was ignored.`)
    return renderFigureImage(`/images/${asset.id}.${asset.ext}`, typstWriter.length(typeof record.width === 'number' ? `${record.width * 0.75}pt` : record.width), captionText(record.caption, ctx), record.align, ctx, referenceLabel(node, ctx), nodeId)
  }
  const source = typeof record.source === "string" ? record.source.trim() : ""
  if (kind === "Mermaid" && source) {
    addDiagnostic(ctx, "Mermaid preview was unavailable; showing the source as a code block.")
    return `#block(fill: luma(245), inset: 7pt, stroke: 0.5pt + luma(205))[#text(size: 8pt)[${typstWriter.text(typstWriter.raw(source))}]]`
  }
  return visibleFallback(node, ctx, `${kind} unavailable`)
}

export function renderMermaid(node: TElement, ctx: TypstRenderContext): string {
  return renderPreparedImage(node, ctx, "Mermaid")
}

export function renderDrawing(node: TElement, ctx: TypstRenderContext): string {
  return renderPreparedImage(node, ctx, "Drawing")
}

export function mediaLinkCard(node: TElement, kind: string, ctx: TypstRenderContext): string {
  const record = node as Record<string, unknown>
  const caption = captionText(record.caption, ctx)
  const rawName = typeof record.name === "string" && record.name ? record.name : ""
  const name = rawName ? typstWriter.text(rawName) : caption || typstWriter.text(`${kind} media`)
  const rawUrl = typeof record.url === "string" ? record.url : typeof record.href === "string" ? record.href : ""
  const url = typstWriter.url(rawUrl)
  if (rawUrl.trim() && !url) addDiagnostic(ctx, `${kind} media URL was unsafe; the card is not clickable.`)
  const title = url ? `#link("${typstWriter.string(url)}")[${name}]` : name
  const details = rawName && caption ? `\n  #text(size: 8pt, fill: luma(110))[${caption}]` : ""
  if (!url) addDiagnostic(ctx, `${kind} media has no URL; rendered as a labeled fallback.`)
  return `#block(fill: luma(247), stroke: 0.5pt + luma(205), inset: 8pt, radius: 4pt)[
  #strong[${typstWriter.text(kind)}]
  #h(4pt)
  ${title}${details}
]`
}

export function renderPlaceholder(node: TElement, ctx: TypstRenderContext): string {
  const record = node as Record<string, unknown>
  const content = typeof record.name === "string" && record.name ? record.name : typeof record.content === "string" && record.content ? record.content : "Upload pending"
  addDiagnostic(ctx, "Pending media placeholder was rendered as a status card.", "info")
  return `#block(fill: luma(247), stroke: (paint: luma(180), thickness: 0.5pt, dash: "dashed"), inset: 8pt, radius: 4pt)[#text(fill: luma(110))[${typstWriter.text(content)}]]`
}
