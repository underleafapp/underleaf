import type { Block, BlockType, VariableDefinition } from "@/types/block"
import { renderSingleBlockOutput, getContentArea, type PdfOptions } from "@/lib/templates/render"
import { resolveBlockMedia } from "@/lib/api"
import { compileVector, renderVectorToSvg, renderVectorToPngBlob, cleanTypstSvg, CompileError } from "@/lib/typst"

export { cleanTypstSvg }
import { renderMermaid, containsForeignObject } from "@/lib/mermaid"
import { renderDrawingSvg, hasEraseStrokes } from "@/lib/drawing"
import { escapeTypst } from "@/lib/templates/escape-typst"
import { buildVariableContext, resolveBlockData } from "@/lib/templates/variables"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "@/lib/fonts"
import { compressImage } from "@/lib/image-compression"
import { logger } from "@/lib/client-logger"

// Blocks whose Typst output is self-contained and meaningful on its own.
// Structural/auto-generated blocks (toc, bibliography, refs, page breaks,
// rules) are excluded because they depend on document context.
const EXPORTABLE_BLOCK_TYPES: ReadonlySet<BlockType> = new Set<BlockType>([
  "cover",
  "section",
  "code",
  "image",
  "problem",
  "table",
  "appendix",
  "math",
  "barchart",
  "mermaid",
  "drawing",
  "callout",
  "blockquote",
  "definition",
  "contact",
  "experience",
  "education",
  "project",
  "shape",
  "list",
  "footnote",
])

export function canExportBlock(block: Block): boolean {
  return EXPORTABLE_BLOCK_TYPES.has(block.type)
}

/**
 * Whether a block can be exported as vector SVG. Photographs (image
 * blocks) and diagram types that must be rasterized (mermaid diagrams
 * with HTML labels, drawings with eraser strokes) are PNG-only.
 */
export function canExportBlockSvg(block: Block): boolean {
  if (!canExportBlock(block)) return false
  if (block.type === "image") return false
  if (block.type === "drawing") {
    return !hasEraseStrokes((block.data as { strokes?: unknown }).strokes)
  }
  return true
}

export interface BlockExportResult {
  blob: Blob
  ext: string
  mime: string
}

const MM_TO_PT = 72 / 25.4
/** Padding around text-bearing blocks; media blocks render edge-to-edge. */
const TEXT_MARGIN_PT = 12

/**
 * Build a standalone Typst source for a single block: a content-sized page
 * (width = the document's content area, height auto) plus the block's own
 * renderer output with doc-level font/heading settings applied.
 */
export function compileBlockSource(
  block: Block,
  pdfOptions?: Partial<PdfOptions>,
  variables?: VariableDefinition[]
): string {
  const context = buildVariableContext(
    [{ id: block.id, type: block.type, data: block.data as Record<string, unknown> }],
    variables ?? []
  )
  const resolved: Block = { ...block, data: resolveBlockData(block.data as Record<string, unknown>, context) }

  const contentWidthMm = getContentArea(pdfOptions).width
  const widthPt = Math.max(200, Math.round(contentWidthMm * MM_TO_PT))
  const marginPt = block.type === "image" || block.type === "mermaid" || block.type === "drawing" ? 0 : TEXT_MARGIN_PT

  const font = resolveFontFamily(pdfOptions?.fontFamily) ?? DEFAULT_FONT_FAMILY
  const textSettings = [`font: "${escapeTypst(font)}"`]
  if (pdfOptions?.fontSize && pdfOptions.fontSize > 0) {
    textSettings.push(`size: ${pdfOptions.fontSize}pt`)
  }

  const parts: string[] = [
    `#set page(width: ${widthPt}pt, height: auto, margin: ${marginPt}pt)`,
    `#set text(${textSettings.join(", ")})`,
    `#set heading(numbering: none)`,
    `#show raw.where(block: true): it => {
  set block(fill: luma(242), inset: 8pt, stroke: 0.5pt + luma(204), radius: 4pt)
  set text(size: 9pt)
  it
}`,
    renderSingleBlockOutput(resolved, pdfOptions),
  ]
  return parts.join("\n\n")
}

/**
 * Export a single block as PNG. Media blocks (image/mermaid/drawing) are
 * taken from their native renders; everything else is compiled through
 * Typst and rasterized by the renderer at 2x with a transparent
 * background.
 */
export async function exportBlockPng(
  block: Block,
  pdfOptions?: Partial<PdfOptions>,
  variables?: VariableDefinition[]
): Promise<BlockExportResult> {
  if (!canExportBlock(block)) {
    throw new CompileError(`This block type cannot be exported as an image`, { kind: "validation" })
  }

  if (block.type === "image") {
    // Block export serves the original file; the imageCompileCache hash must
    // not claim PDF-style compression was applied (see resolveBlockMedia).
    const media = await resolveBlockMedia(block, { pdfOptions, transparentPng: true, compress: false })
    if (!media) throw new CompileError("This image block has no file to export", { kind: "validation" })
    return { blob: media.file, ext: media.ext, mime: media.file.type || "image/png" }
  }

  if (block.type === "mermaid" || block.type === "drawing") {
    const media = await resolveBlockMedia(block, { pdfOptions, forcePng: true, transparentPng: true, compress: false })
    if (!media) throw new CompileError("This diagram has nothing to export", { kind: "validation" })
    return { blob: media.file, ext: "png", mime: "image/png" }
  }

  const source = compileBlockSource(block, pdfOptions, variables)
  const artifact = await compileVector(source)
  const blob = await renderVectorToPngBlob(artifact.pdf, { scale: 2 })
  return { blob, ext: "png", mime: "image/png" }
}

/**
 * Export a single block as SVG. Mermaid and drawing blocks export their
 * native SVG; everything else goes through the Typst vector pipeline.
 */
export async function exportBlockSvg(
  block: Block,
  pdfOptions?: Partial<PdfOptions>,
  variables?: VariableDefinition[]
): Promise<BlockExportResult> {
  if (!canExportBlock(block)) {
    throw new CompileError(`This block type cannot be exported as SVG`, { kind: "validation" })
  }

  if (block.type === "image") {
    throw new CompileError("Image blocks are exported as PNG", { kind: "validation" })
  }

  if (block.type === "mermaid") {
    const d = block.data as { source?: unknown; theme?: unknown }
    const source = typeof d.source === "string" ? d.source.trim() : ""
    if (!source) throw new CompileError("This diagram has nothing to export", { kind: "validation" })
    const rendered = await renderMermaid(source, d.theme)
    if (containsForeignObject(rendered.svg)) {
      throw new CompileError("This diagram uses HTML labels and can only be exported as PNG", { kind: "validation" })
    }
    return { blob: new Blob([rendered.svg], { type: "image/svg+xml" }), ext: "svg", mime: "image/svg+xml" }
  }

  if (block.type === "drawing") {
    const strokes = (block.data as { strokes?: unknown }).strokes
    if (!Array.isArray(strokes) || strokes.length === 0) {
      throw new CompileError("This drawing has nothing to export", { kind: "validation" })
    }
    if (hasEraseStrokes(strokes)) {
      throw new CompileError("Drawings with eraser strokes can only be exported as PNG", { kind: "validation" })
    }
    const { svg } = renderDrawingSvg(strokes)
    return { blob: new Blob([svg], { type: "image/svg+xml" }), ext: "svg", mime: "image/svg+xml" }
  }

  const source = compileBlockSource(block, pdfOptions, variables)
  const artifact = await compileVector(source)
  const svg = cleanTypstSvg(await renderVectorToSvg(artifact.pdf))
  return { blob: new Blob([svg], { type: "image/svg+xml" }), ext: "svg", mime: "image/svg+xml" }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read blob"))
    reader.readAsDataURL(blob)
  })
}

/** Longest raster edge embedded into Markdown/HTML exports. */
const EMBED_MAX_WIDTH = 1600

/**
 * Shrink a raster file for portable-export embedding. A 20 MP photo would
 * otherwise become a multi-MB base64 data URL inside the .md/.html. PNG
 * transparency survives (the compressor keeps the input format); if the
 * resized output is not smaller, the original is returned unchanged.
 */
export async function downscaleForEmbedding(file: File): Promise<File> {
  const resized = await compressImage(file, { maxWidth: EMBED_MAX_WIDTH, quality: 0.85 })
  return resized.size >= file.size ? file : resized
}

/**
 * Rasterize a non-text block to a PNG data URL, for embedding into
 * Markdown/HTML exports. Text blocks (section, table, math, …) return
 * null — they are exported as markup, not pixels.
 */
export async function renderBlockPngDataUrl(
  block: Block,
  pdfOptions?: Partial<PdfOptions>,
  variables?: VariableDefinition[]
): Promise<string | null> {
  try {
    if (block.type === "image" || block.type === "mermaid" || block.type === "drawing") {
      const media = await resolveBlockMedia(block, { pdfOptions, forcePng: true, transparentPng: true, compress: false })
      if (!media) return null
      const file = await downscaleForEmbedding(media.file)
      return await blobToDataUrl(file)
    }
    if (block.type === "barchart" || block.type === "shape") {
      const { blob } = await exportBlockPng(block, pdfOptions, variables)
      return await blobToDataUrl(blob)
    }
    return null
  } catch (e) {
    logger.warn(
      `[export-markdown] failed to rasterize ${block.type} block: ${e instanceof Error ? e.message : String(e)}`
    )
    return null
  }
}
