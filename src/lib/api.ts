import type { Block, VariableDefinition } from "@/types/block"
import { renderTemplate, getContentArea, type PdfOptions, type SourceMapEntry } from "./templates/render"
import { compileToPdf, warmTypst, CompileError, type CompileResult } from "./typst"
import { blocksToDocxBlob } from "./export-docx"
import { validateBlocks } from "./validation"
import { compressImage, getTargetWidth, qualityFromLevel, applyImageCrop } from "./image-compression"
import { renderMermaid, mermaidSvgToFile, svgToPngBlob, containsForeignObject } from "./mermaid"
import { renderDrawingSvg, drawingSvgToFile, rasterizeDrawingToPng, hasEraseStrokes, DRAWING_BOARD } from "./drawing"
import { logger } from "@/lib/client-logger"

interface ImageCacheEntry {
  blockHash: string
  file: File
  localId: string
}

const imageCompileCache = new Map<string, ImageCacheEntry>()
const IMAGE_CACHE_MAX = 30
export const IMAGE_CACHE_MAX_BYTES = 64 * 1024 * 1024
let imageCompileCacheBytes = 0

interface MermaidCacheEntry {
  hash: string
  svg: string
  viewBox: { width: number; height: number } | null
  /** Transparent PNG rasterization, only for foreignObject SVGs; null otherwise. */
  png: File | null
}

const mermaidCompileCache = new Map<string, MermaidCacheEntry>()
const MERMAID_CACHE_MAX = 30

interface DrawingCacheEntry {
  hash: string
  svg: string | null
  png: File | null
}

const drawingCompileCache = new Map<string, DrawingCacheEntry>()
const DRAWING_CACHE_MAX = 30

// The board is a fixed constant, so the logical size never needs rendering to
// be known — it drives the width-fit math in the template renderers.
const drawingViewBox = { width: DRAWING_BOARD.w, height: DRAWING_BOARD.h }

function computeImageBlockHash(block: Block, pdfOptions?: Partial<PdfOptions>, compress = true): string {
  const d = block.data as Record<string, unknown>
  const file = d.file as File | null
  const fileTag = file ? `${file.name}:${file.size}:${file.lastModified}` : ""
  let compTag = "comp:off"
  if (compress) {
    const comp = pdfOptions?.imageCompression
    compTag = comp?.enabled ? `comp:${comp.level ?? 70}` : "comp:off"
  }
  return `${fileTag}|${d.imageUrl ?? ""}|${d.crop ? JSON.stringify(d.crop) : ""}|${String(d.naturalWidth)}|${String(d.naturalHeight)}|${String(d.width)}|${compTag}`
}

export function clearImageCompileCache() {
  imageCompileCache.clear()
  imageCompileCacheBytes = 0
  mermaidCompileCache.clear()
  drawingCompileCache.clear()
}

function touchCacheEntry<K, V>(cache: Map<K, V>, key: K, value: V): void {
  cache.delete(key)
  cache.set(key, value)
}

function cacheImageEntry(key: string, entry: ImageCacheEntry): void {
  const previous = imageCompileCache.get(key)
  if (previous) {
    imageCompileCacheBytes -= previous.file.size
    imageCompileCache.delete(key)
  }
  if (entry.file.size > IMAGE_CACHE_MAX_BYTES) return

  imageCompileCache.set(key, entry)
  imageCompileCacheBytes += entry.file.size
  while (imageCompileCache.size > IMAGE_CACHE_MAX || imageCompileCacheBytes > IMAGE_CACHE_MAX_BYTES) {
    const oldestKey = imageCompileCache.keys().next().value
    if (oldestKey === undefined) break
    const oldest = imageCompileCache.get(oldestKey)
    imageCompileCache.delete(oldestKey)
    if (oldest) imageCompileCacheBytes -= oldest.file.size
  }
}

async function resolveMermaidRender(b: Block): Promise<{ svg: string; viewBox: { width: number; height: number } | null; png: File | null } | null> {
  const md = b.data as { source?: unknown; theme?: unknown }
  const source = typeof md?.source === "string" ? md.source.trim() : ""
  if (!source) return null

  const hash = `${source}|${md?.theme ?? "default"}`
  const cached = mermaidCompileCache.get(b.id)
  if (cached && cached.hash === hash) {
    touchCacheEntry(mermaidCompileCache, b.id, cached)
    return { svg: cached.svg, viewBox: cached.viewBox, png: cached.png }
  }

  try {
    const rendered = await renderMermaid(source, md?.theme)
    const png = containsForeignObject(rendered.svg)
      ? await rasterizeMermaidToPng(rendered.svg, b.id)
      : null
    const entry: MermaidCacheEntry = { hash, svg: rendered.svg, viewBox: rendered.viewBox, png }
    touchCacheEntry(mermaidCompileCache, b.id, entry)
    if (mermaidCompileCache.size > MERMAID_CACHE_MAX) {
      const firstKey = mermaidCompileCache.keys().next().value
      if (firstKey) mermaidCompileCache.delete(firstKey)
    }
    return { svg: rendered.svg, viewBox: rendered.viewBox, png }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    throw new CompileError(`Mermaid block "${b.id}" failed to render: ${message}`)
  }
}

// Some diagram types (e.g. venn) and user init directives emit labels as HTML
// inside <foreignObject>, which Typst's SVG renderer silently drops. Rasterize
// those to a transparent PNG so the labels survive. On failure we degrade to
// the raw SVG (the previous behavior) instead of failing the whole compile.
async function rasterizeMermaidToPng(svg: string, blockId: string): Promise<File | null> {
  try {
    const png = await svgToPngBlob(svg, { whiteBackground: false })
    return new File([png], "diagram.png", { type: "image/png" })
  } catch (e) {
    logger.warn(
      `[api] mermaid block ${blockId} uses HTML labels and rasterization failed, embedding raw svg: ${e instanceof Error ? e.message : String(e)}`
    )
    return null
  }
}

interface ResolvedDrawing {
  file: File
  ext: "svg" | "png"
  viewBox: { width: number; height: number }
}

function evictDrawingCacheEntry() {
  if (drawingCompileCache.size <= DRAWING_CACHE_MAX) return
  const firstKey = drawingCompileCache.keys().next().value
  if (firstKey) drawingCompileCache.delete(firstKey)
}

// Vector render for the PDF path. Eraser passes serialize as SVG <mask>s,
// which Typst's SVG backend does not fully support, so erase-containing
// drawings are rasterized to PNG instead (mirrors the mermaid foreignObject
// fallback).
async function resolveDrawingRender(b: Block): Promise<ResolvedDrawing | null> {
  const strokes = (b.data as { strokes?: unknown }).strokes
  if (!Array.isArray(strokes) || strokes.length === 0) return null

  const hash = JSON.stringify(strokes)
  let cached = drawingCompileCache.get(b.id)
  if (cached?.hash === hash && cached.svg !== null) {
    touchCacheEntry(drawingCompileCache, b.id, cached)
    return { file: drawingSvgToFile(cached.svg), ext: "svg", viewBox: drawingViewBox }
  }

  try {
    if (hasEraseStrokes(strokes)) {
      const file = await rasterizeDrawingToPng(strokes)
      if (cached?.hash === hash) {
        cached.png = file
        touchCacheEntry(drawingCompileCache, b.id, cached)
      } else {
        cached = { hash, svg: null, png: file }
        touchCacheEntry(drawingCompileCache, b.id, cached)
      }
      evictDrawingCacheEntry()
      return { file, ext: "png", viewBox: drawingViewBox }
    }
    const rendered = renderDrawingSvg(strokes)
    const file = drawingSvgToFile(rendered.svg)
    if (cached?.hash === hash) {
      cached.svg = rendered.svg
      touchCacheEntry(drawingCompileCache, b.id, cached)
    } else {
      cached = { hash, svg: rendered.svg, png: null }
      touchCacheEntry(drawingCompileCache, b.id, cached)
    }
    evictDrawingCacheEntry()
    return { file, ext: "svg", viewBox: drawingViewBox }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    throw new CompileError(`Drawing block "${b.id}" failed to render: ${message}`)
  }
}

// Rasterized render for the DOCX path. The PNG is cached alongside the SVG so
// repeated exports of unchanged strokes don't re-render.
async function resolveDrawingPng(b: Block): Promise<ResolvedDrawing | null> {
  const strokes = (b.data as { strokes?: unknown }).strokes
  if (!Array.isArray(strokes) || strokes.length === 0) return null

  const hash = JSON.stringify(strokes)
  let cached = drawingCompileCache.get(b.id)
  if (cached?.hash === hash && cached.png !== null) {
    touchCacheEntry(drawingCompileCache, b.id, cached)
    return { file: cached.png, ext: "png", viewBox: drawingViewBox }
  }

  try {
    const file = await rasterizeDrawingToPng(strokes)
    if (cached?.hash === hash) {
      cached.png = file
      touchCacheEntry(drawingCompileCache, b.id, cached)
    } else {
      cached = { hash, svg: null, png: file }
      touchCacheEntry(drawingCompileCache, b.id, cached)
    }
    evictDrawingCacheEntry()
    return { file, ext: "png", viewBox: drawingViewBox }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    throw new CompileError(`Drawing block "${b.id}" PNG export failed: ${message}`)
  }
}

export type { PdfOptions, SourceMapEntry }

export { defaultPdfOptions } from "@/lib/pdf-options"

function sanitizeData(block: Block): Record<string, unknown> {
  const data = (block.data ?? {}) as Record<string, unknown>
  const { file, preview, ...rest } = data
  if (block.type === "image") {
    return { ...rest, caption: (rest.caption as string) || "", width: (rest.width as string) || "100%" }
  }
  return rest
}

export function getTypstSource(title: string, blocks: Block[], pdfOptions?: PdfOptions, variables?: VariableDefinition[]): { source: string; sourceMap: SourceMapEntry[] } {
  const validation = validateBlocks(blocks, pdfOptions?.enforceMandatory ?? false)
  if (!validation.valid) {
    const errorMessages = Object.entries(validation.errors)
      .map(([id, msg]) => `${id}: ${msg}`)
      .join("; ")
    throw new CompileError(`Block validation failed: ${errorMessages}`, { kind: "validation" })
  }

  let imgCounter = 1
  function process(b: Block): { id: string; type: string; data: Record<string, unknown> } {
    let result: any
    if (b.type === "image") {
      const imgData = b.data as any
      if (imgData.file && typeof imgData.file.name === "string") {
        const ext = imgData.file.name.split(".").pop() || "png"
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: `image${imgCounter++}`, _ext: ext } }
      } else {
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
      }
    } else if (b.type === "barchart") {
      result = { id: b.id, type: b.type, data: sanitizeData(b) }
    } else if (b.type === "mermaid") {
      result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
    } else if (b.type === "drawing") {
      result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
    } else {
      result = { id: b.id, type: b.type, data: sanitizeData(b) }
    }
    return result
  }
  const sanitized = blocks.filter(b => !b.disabled).map(process)
  return renderTemplate(title, sanitized, pdfOptions, variables)
}

async function resolveImageFile(imgData: any): Promise<File | null> {
  if (imgData.file && typeof imgData.file.name === "string") {
    return imgData.file
  }
  if (imgData.imageUrl) {
    try {
      const res = await fetch(imgData.imageUrl)
      if (!res.ok) return null
      const blob = await res.blob()
      const ext = blob.type.split("/")[1] || "png"
      return new File([blob], `image.${ext}`, { type: blob.type })
    } catch {
      return null
    }
  }
  return null
}

export type MediaExportKind = "pdf" | "docx" | "block"

export interface BlockMediaOptions {
  pdfOptions?: Partial<PdfOptions>
  /** Rasterize mermaid/drawing to PNG even when SVG would be fine (DOCX + block-PNG export). */
  forcePng?: boolean
  /** Transparent PNG for mermaid rasterization (block export); DOCX wants white. */
  transparentPng?: boolean
  /** Apply image compression (PDF compile only). */
  compress?: boolean
  /** Export path, used for log wording. */
  kind?: MediaExportKind
}

export interface ResolvedBlockMedia {
  id: string
  file: File
  ext: string
  naturalWidth?: number | null
  naturalHeight?: number | null
}

/**
 * Resolve the file backing a media block (image/mermaid/drawing) for
 * export, sharing the compile caches across PDF, DOCX and block exports.
 * Returns null for non-media blocks or when the block has no content to
 * render; render failures throw {@link CompileError}.
 */
export async function resolveBlockMedia(block: Block, opts: BlockMediaOptions = {}): Promise<ResolvedBlockMedia | null> {
  if (block.type === "image") {
    const imgData = block.data as any
    const blockHash = computeImageBlockHash(block, opts.pdfOptions, opts.compress !== false)
    const cached = imageCompileCache.get(block.id)
    if (cached && cached.blockHash === blockHash) {
      touchCacheEntry(imageCompileCache, block.id, cached)
      return { id: cached.localId, file: cached.file, ext: cached.file.name.split(".").pop() || "png" }
    }

    let file = await resolveImageFile(imgData)
    if (!file) return null

    if (imgData.crop && typeof imgData.crop.x === "number") {
      try {
        const cropped = await applyImageCrop(file, imgData.crop)
        if (cropped !== file) file = cropped
      } catch (e) {
        const prefix = opts.kind === "docx" ? "DOCX " : ""
        logger.warn(`[api] ${prefix}image crop failed, using original: ${e instanceof Error ? e.message : String(e)}`)
      }
    }

    if (opts.compress && !imgData.imageUrl) {
      const comp = opts.pdfOptions?.imageCompression
      const contentArea = getContentArea(opts.pdfOptions)
      const level = comp?.level ?? 70
      const quality = qualityFromLevel(level, file.size)
      const originalFile = file
      if (comp?.enabled && imgData.naturalWidth && imgData.naturalHeight) {
        try {
          const pct = parseFloat(String(imgData.width || "100").replace("%", ""))
          const targetWidth = getTargetWidth(
            Number.isFinite(pct) && pct > 0 ? pct : 100,
            imgData.naturalWidth,
            contentArea.width,
          )
          const compressed = await compressImage(file, { maxWidth: targetWidth, quality })
          file = compressed.size >= originalFile.size ? originalFile : compressed
        } catch (e) {
          logger.warn(`[api] image compression failed (maxWidth), using original: ${e instanceof Error ? e.message : String(e)}`)
          file = originalFile
        }
      } else if (comp?.enabled) {
        try {
          const compressed = await compressImage(file, { quality })
          file = compressed.size >= originalFile.size ? originalFile : compressed
        } catch (e) {
          logger.warn(`[api] image compression failed (no width), using original: ${e instanceof Error ? e.message : String(e)}`)
          file = originalFile
        }
      }
    }

    const imgId = crypto.randomUUID()
    cacheImageEntry(block.id, { blockHash, file, localId: imgId })
    return { id: imgId, file, ext: file.name.split(".").pop() || "png" }
  }

  if (block.type === "mermaid") {
    const rendered = await resolveMermaidRender(block)
    if (!rendered) return null
    const png = rendered.png
    let file: File
    if (opts.forcePng) {
      try {
        const blob = await svgToPngBlob(rendered.svg, { whiteBackground: !opts.transparentPng })
        file = new File([blob], "diagram.png", { type: "image/png" })
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        throw new CompileError(`Mermaid block "${block.id}" PNG export failed: ${message}`)
      }
    } else {
      file = png ?? mermaidSvgToFile(rendered.svg)
    }
    return { id: crypto.randomUUID(), file, ext: opts.forcePng ? "png" : (png ? "png" : "svg"), naturalWidth: rendered.viewBox?.width, naturalHeight: rendered.viewBox?.height }
  }

  if (block.type === "drawing") {
    const rendered = opts.forcePng ? await resolveDrawingPng(block) : await resolveDrawingRender(block)
    if (!rendered) return null
    return { id: crypto.randomUUID(), file: rendered.file, ext: rendered.ext, naturalWidth: rendered.viewBox.width, naturalHeight: rendered.viewBox.height }
  }

  return null
}

interface ProcessedBlock {
  id: string
  type: string
  data: Record<string, unknown>
  media?: ResolvedBlockMedia
}

async function processBlockForExport(b: Block, opts: BlockMediaOptions): Promise<ProcessedBlock> {
  if (b.type === "barchart") {
    return { id: b.id, type: b.type, data: sanitizeData(b) }
  }
  const media = await resolveBlockMedia(b, opts)
  if (media) {
    const extra: Record<string, unknown> = { _imageId: media.id, _ext: media.ext }
    if (media.naturalWidth != null) extra.naturalWidth = media.naturalWidth
    if (media.naturalHeight != null) extra.naturalHeight = media.naturalHeight
    return { id: b.id, type: b.type, data: { ...sanitizeData(b), ...extra }, media }
  }
  if (b.type === "image") {
    if (opts.kind === "docx") {
      logger.warn(`[api] DOCX image block ${b.id} has no file, skipping in export`)
    } else if (opts.kind === "pdf") {
      logger.warn(`[api] image block ${b.id} has no file, skipping in PDF`)
    } else {
      logger.warn(`[api] image block ${b.id} has no file, skipping in export`)
    }
  }
  return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
}

async function processAllForExport(blocks: Block[], opts: BlockMediaOptions): Promise<ProcessedBlock[]> {
  const results = await Promise.allSettled(blocks.filter(b => !b.disabled).map(b => processBlockForExport(b, opts)))
  const sanitized: ProcessedBlock[] = []
  for (const r of results) {
    if (r.status === "fulfilled") {
      sanitized.push(r.value)
    } else if (r.reason instanceof CompileError) {
      throw r.reason
    }
  }
  return sanitized
}

export async function submitCompile(
  title: string,
  blocks: Block[],
  pdfOptions?: PdfOptions,
  variables?: VariableDefinition[],
  signal?: AbortSignal
): Promise<CompileResult> {
  const validation = validateBlocks(blocks, pdfOptions?.enforceMandatory ?? false)
  if (!validation.valid) {
    const errorMessages = Object.entries(validation.errors)
      .map(([id, msg]) => `${id}: ${msg}`)
      .join("; ")
    throw new CompileError(`Block validation failed: ${errorMessages}`, { kind: "validation" })
  }

  const processed = await processAllForExport(blocks, { pdfOptions, compress: true, kind: "pdf" })
  const sanitized = processed.map(({ id, type, data }) => ({ id, type, data }))
  const images = processed
    .filter((p) => p.media)
    .map((p) => ({ id: p.media!.id, file: p.media!.file }))

  const { source: typstSource, sourceMap } = renderTemplate(title, sanitized, pdfOptions, variables)
  return compileToPdf(typstSource, images, signal, sourceMap)
}

export async function submitDocxExport(
  title: string,
  blocks: Block[],
  pdfOptions?: PdfOptions,
): Promise<Blob> {
  // DOCX never compresses: `compress: false` keeps the image cache hash
  // (`comp:off`) honest, so a DOCX export can't serve its uncompressed file
  // to a later PDF compile that expects the compressed one (and vice versa).
  const processed = await processAllForExport(blocks, { pdfOptions, forcePng: true, kind: "docx", compress: false })
  const sanitized = processed.map(({ id, type, data }) => ({ id, type, data }))
  const images = processed
    .filter((p) => p.media)
    .map((p) => ({ id: p.media!.id, file: p.media!.file }))

  return blocksToDocxBlob(title, sanitized, images, pdfOptions)
}

export { warmTypst }
