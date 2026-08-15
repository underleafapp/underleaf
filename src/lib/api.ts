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

function computeImageBlockHash(block: Block, pdfOptions?: PdfOptions): string {
  const d = block.data as Record<string, unknown>
  const file = d.file as File | null
  const fileTag = file ? `${file.name}:${file.size}:${file.lastModified}` : ""
  const comp = pdfOptions?.imageCompression
  const compTag = comp?.enabled ? `comp:${comp.level ?? 70}` : "comp:off"
  return `${fileTag}|${d.imageUrl ?? ""}|${d.crop ? JSON.stringify(d.crop) : ""}|${String(d.naturalWidth)}|${String(d.naturalHeight)}|${String(d.width)}|${compTag}`
}

export function clearImageCompileCache() {
  imageCompileCache.clear()
  mermaidCompileCache.clear()
  drawingCompileCache.clear()
}

async function resolveMermaidRender(b: Block): Promise<{ svg: string; viewBox: { width: number; height: number } | null; png: File | null } | null> {
  const md = b.data as { source?: unknown; theme?: unknown }
  const source = typeof md?.source === "string" ? md.source.trim() : ""
  if (!source) return null

  const hash = `${source}|${md?.theme ?? "default"}`
  const cached = mermaidCompileCache.get(b.id)
  if (cached && cached.hash === hash) return { svg: cached.svg, viewBox: cached.viewBox, png: cached.png }

  try {
    const rendered = await renderMermaid(source, md?.theme)
    const png = containsForeignObject(rendered.svg)
      ? await rasterizeMermaidToPng(rendered.svg, b.id)
      : null
    const entry: MermaidCacheEntry = { hash, svg: rendered.svg, viewBox: rendered.viewBox, png }
    mermaidCompileCache.set(b.id, entry)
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
    return { file: drawingSvgToFile(cached.svg), ext: "svg", viewBox: drawingViewBox }
  }

  try {
    if (hasEraseStrokes(strokes)) {
      const file = await rasterizeDrawingToPng(strokes)
      if (cached?.hash === hash) {
        cached.png = file
      } else {
        cached = { hash, svg: null, png: file }
        drawingCompileCache.set(b.id, cached)
      }
      evictDrawingCacheEntry()
      return { file, ext: "png", viewBox: drawingViewBox }
    }
    const rendered = renderDrawingSvg(strokes)
    const file = drawingSvgToFile(rendered.svg)
    if (cached?.hash === hash) {
      cached.svg = rendered.svg
    } else {
      cached = { hash, svg: rendered.svg, png: null }
      drawingCompileCache.set(b.id, cached)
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
    return { file: cached.png, ext: "png", viewBox: drawingViewBox }
  }

  try {
    const file = await rasterizeDrawingToPng(strokes)
    if (cached?.hash === hash) {
      cached.png = file
    } else {
      cached = { hash, svg: null, png: file }
      drawingCompileCache.set(b.id, cached)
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

  const images: Array<{ id: string; file: File }> = []
  const contentArea = getContentArea(pdfOptions)

  async function process(b: Block): Promise<{ id: string; type: string; data: Record<string, unknown> }> {
    let result: any
    if (b.type === "image") {
      const imgData = b.data as any

      const blockHash = computeImageBlockHash(b, pdfOptions)
      const cached = imageCompileCache.get(b.id)
      if (cached && cached.blockHash === blockHash) {
        images.push({ id: cached.localId, file: cached.file })
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: cached.localId, _ext: cached.file.name.split(".").pop() || "png" } }
      } else {
        let file = await resolveImageFile(imgData)
        if (file) {
          const imgId = crypto.randomUUID()
          const alreadyUploaded = !!imgData.imageUrl

          if (imgData.crop && typeof imgData.crop.x === "number") {
            try {
              const cropped = await applyImageCrop(file, imgData.crop)
              if (cropped !== file) {
                file = cropped
              }
            } catch (e) {
              logger.warn(`[api] image crop failed, using original: ${e instanceof Error ? e.message : String(e)}`)
            }
          }

          if (!alreadyUploaded) {
            const comp = pdfOptions?.imageCompression
            if (comp?.enabled && imgData.naturalWidth && imgData.naturalHeight) {
              const level = comp.level ?? 70
              const pct = parseFloat(String(imgData.width || "100").replace("%", ""))
              const targetWidth = getTargetWidth(
                Number.isFinite(pct) && pct > 0 ? pct : 100,
                imgData.naturalWidth,
                contentArea.width,
              )
              const quality = qualityFromLevel(level, file.size)
              const originalFile = file
              try {
                file = await compressImage(file, { maxWidth: targetWidth, quality })
                if (file.size >= originalFile.size) {
                  file = originalFile
                }
              } catch (e) {
                logger.warn(`[api] image compression failed (maxWidth), using original: ${e instanceof Error ? e.message : String(e)}`)
                file = originalFile
              }
            } else if (comp?.enabled) {
              const level = comp.level ?? 70
              const quality = qualityFromLevel(level, file.size)
              const originalFile = file
              try {
                file = await compressImage(file, { quality })
                if (file.size >= originalFile.size) {
                  file = originalFile
                }
              } catch (e) {
                logger.warn(`[api] image compression failed (no width), using original: ${e instanceof Error ? e.message : String(e)}`)
                file = originalFile
              }
            }
          }
          images.push({ id: imgId, file })

          imageCompileCache.set(b.id, { blockHash, file, localId: imgId })
          if (imageCompileCache.size > IMAGE_CACHE_MAX) {
            const firstKey = imageCompileCache.keys().next().value
            if (firstKey) imageCompileCache.delete(firstKey)
          }

          result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: imgId, _ext: file.name.split(".").pop() || "png" } }
        } else {
          logger.warn(`[api] image block ${b.id} has no file, skipping in PDF`)
          result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
        }
      }
    } else if (b.type === "barchart") {
      result = { id: b.id, type: b.type, data: sanitizeData(b) }
    } else if (b.type === "mermaid") {
      const rendered = await resolveMermaidRender(b)
      if (rendered) {
        const imgId = crypto.randomUUID()
        const png = rendered.png
        const file = png ?? mermaidSvgToFile(rendered.svg)
        images.push({ id: imgId, file })
        result = {
          id: b.id,
          type: b.type,
          data: {
            ...sanitizeData(b),
            _imageId: imgId,
            _ext: png ? "png" : "svg",
            naturalWidth: rendered.viewBox?.width,
            naturalHeight: rendered.viewBox?.height,
          },
        }
      } else {
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
      }
    } else if (b.type === "drawing") {
      const rendered = await resolveDrawingRender(b)
      if (rendered) {
        const imgId = crypto.randomUUID()
        images.push({ id: imgId, file: rendered.file })
        result = {
          id: b.id,
          type: b.type,
          data: {
            ...sanitizeData(b),
            _imageId: imgId,
            _ext: rendered.ext,
            naturalWidth: rendered.viewBox.width,
            naturalHeight: rendered.viewBox.height,
          },
        }
      } else {
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
      }
    } else {
      result = { id: b.id, type: b.type, data: sanitizeData(b) }
    }
    return result
  }

  const results = await Promise.allSettled(blocks.filter(b => !b.disabled).map(process))
  const sanitized: Array<{ id: string; type: string; data: Record<string, unknown> }> = []
  for (const r of results) {
    if (r.status === "fulfilled") {
      sanitized.push(r.value)
    } else if (r.reason instanceof CompileError) {
      throw r.reason
    }
  }

  const { source: typstSource, sourceMap } = renderTemplate(title, sanitized, pdfOptions, variables)
  return compileToPdf(typstSource, images, signal, sourceMap)
}

export async function submitDocxExport(
  title: string,
  blocks: Block[],
  pdfOptions?: PdfOptions,
): Promise<Blob> {
  const images: Array<{ id: string; file: File }> = []

  async function sanitize(b: Block): Promise<{ id: string; type: string; data: Record<string, unknown> }> {
    let result: any
    if (b.type === "image") {
      const imgData = b.data as any
      let file = await resolveImageFile(imgData)
      if (file) {
        const imgId = crypto.randomUUID()
        if (imgData.crop && typeof imgData.crop.x === "number") {
          try {
            const cropped = await applyImageCrop(file, imgData.crop)
            if (cropped !== file) file = cropped
          } catch (e) {
            logger.warn(`[api] DOCX image crop failed, using original: ${e instanceof Error ? e.message : String(e)}`)
          }
        }
        images.push({ id: imgId, file })
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: imgId, _ext: file.name.split(".").pop() || "png" } }
      } else {
        logger.warn(`[api] DOCX image block ${b.id} has no file, skipping in export`)
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
      }
    } else if (b.type === "mermaid") {
      const rendered = await resolveMermaidRender(b)
      if (rendered) {
        try {
          const png = await svgToPngBlob(rendered.svg)
          const imgId = crypto.randomUUID()
          const file = new File([png], "diagram.png", { type: "image/png" })
          images.push({ id: imgId, file })
          result = {
            id: b.id,
            type: b.type,
            data: {
              ...sanitizeData(b),
              _imageId: imgId,
              _ext: "png",
              naturalWidth: rendered.viewBox?.width,
              naturalHeight: rendered.viewBox?.height,
            },
          }
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e)
          throw new CompileError(`Mermaid block "${b.id}" PNG export failed: ${message}`)
        }
      } else {
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
      }
    } else if (b.type === "drawing") {
      const rendered = await resolveDrawingPng(b)
      if (rendered) {
        const imgId = crypto.randomUUID()
        images.push({ id: imgId, file: rendered.file })
        result = {
          id: b.id,
          type: b.type,
          data: {
            ...sanitizeData(b),
            _imageId: imgId,
            _ext: "png",
            naturalWidth: rendered.viewBox.width,
            naturalHeight: rendered.viewBox.height,
          },
        }
      } else {
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
      }
    } else {
      result = { id: b.id, type: b.type, data: sanitizeData(b) }
    }
    return result
  }

  const results = await Promise.allSettled(blocks.filter(b => !b.disabled).map(sanitize))
  const sanitized: Array<{ id: string; type: string; data: Record<string, unknown> }> = []
  for (const r of results) {
    if (r.status === "fulfilled") {
      sanitized.push(r.value)
    } else if (r.reason instanceof CompileError) {
      throw r.reason
    }
  }

  return blocksToDocxBlob(title, sanitized, images, pdfOptions)
}

export { warmTypst }
