import type { Value } from "platejs"
import { containsForeignObject, mermaidSvgToFile, renderMermaid, svgToPngBlob } from "@/lib/mermaid"
import { drawingSvgToFile, hasEraseStrokes, rasterizeDrawingToPng, renderDrawingSvg } from "@/lib/drawing"
import { applyImageCrop, compressImage, getTargetWidth, qualityFromLevel } from "@/lib/image-compression"
import { getContentArea, type PdfOptions } from "@/lib/templates/render"
import { logger } from "@/lib/client-logger"

export interface ResolvedTypstMedia {
  id: string
  file: File
  ext: string
}

const remoteFileCache = new Map<string, Promise<File | null>>()
const processedMediaCache = new Map<string, { file: File; ext: string }>()
const MEDIA_CACHE_LIMIT = 64

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Compilation aborted", "AbortError")
}

function hashString(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function hashBytes(bytes: Uint8Array): string {
  let hash = 2166136261
  for (const byte of bytes) {
    hash ^= byte
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function mediaId(prefix: string, nodeKey: string, fingerprint: string): string {
  return `${prefix}_${nodeKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48)}_${fingerprint}`
}

function rememberMedia(key: string, value: { file: File; ext: string }): void {
  processedMediaCache.delete(key)
  processedMediaCache.set(key, value)
  while (processedMediaCache.size > MEDIA_CACHE_LIMIT) {
    const oldest = processedMediaCache.keys().next().value as string
    processedMediaCache.delete(oldest)
  }
}

function getProcessedMedia(key: string): { file: File; ext: string } | undefined {
  const value = processedMediaCache.get(key)
  if (!value) return undefined
  // Promote hits so the bounded cache behaves as an LRU, not FIFO.
  processedMediaCache.delete(key)
  processedMediaCache.set(key, value)
  return value
}

async function resolveImageFile(node: Record<string, unknown>, signal?: AbortSignal): Promise<File | null> {
  throwIfAborted(signal)
  if (typeof File !== "undefined" && node.file instanceof File) return node.file
  const url = typeof node.url === "string" ? node.url : typeof node.imageUrl === "string" ? node.imageUrl : ""
  if (!url) return null
  const cached = remoteFileCache.get(url)
  if (cached) return cached
  const load = (async () => {
    if (url.startsWith("data:")) {
      const comma = url.indexOf(",")
      if (comma === -1) return null
      const metadata = url.slice(5, comma)
      const dataPart = url.slice(comma + 1)
      const [declaredMimeType, ...parameters] = metadata.split(";")
      const mimeType = declaredMimeType || "application/octet-stream"
      const isBase64 = parameters.some((parameter) => parameter.toLowerCase() === "base64")
      try {
        const bytes = isBase64
          ? Uint8Array.from(atob(dataPart), (char) => char.charCodeAt(0))
          : new TextEncoder().encode(decodeURIComponent(dataPart))
        const ext = mimeType.split("/")[1]?.split("+")[0] ?? "bin"
        return new File([bytes], `image.${ext}`, { type: mimeType })
      } catch {
        return null
      }
    }
    if (url.startsWith("blob:") || url.startsWith("http://") || url.startsWith("https://") || url.startsWith("/")) {
      try {
        // The shared request intentionally is not tied to one compile's abort
        // signal. A later revision can reuse the bytes already in flight; the
        // caller still checks its signal immediately after awaiting this value.
        const res = await fetch(url)
        if (!res.ok) return null
        const blob = await res.blob()
        const ext = blob.type.split("/")[1] || "png"
        return new File([blob], `image.${ext}`, { type: blob.type })
      } catch {
        return null
      }
    }
    return null
  })()
  remoteFileCache.set(url, load)
  const file = await load
  if (!file) remoteFileCache.delete(url)
  return file
}

export async function resolvePlateMedia(
  value: Value,
  pdfOptions?: Partial<PdfOptions>,
  signal?: AbortSignal,
): Promise<{ processedValue: Value; images: Array<{ id: string; file: File }> }> {
  const images: Array<{ id: string; file: File }> = []

  async function processNode(node: unknown, path: string): Promise<unknown> {
    throwIfAborted(signal)
    if (!node || typeof node !== "object") return node
    const el = { ...(node as Record<string, unknown>) }
    const nodeKey = typeof el.id === "string" && el.id.trim() ? el.id.trim() : path

    if (el.type === "img" || el.type === "image") {
      let file = await resolveImageFile(el, signal)
      if (file) {
        throwIfAborted(signal)
        const originalBytes = await file.arrayBuffer()
        throwIfAborted(signal)
        const originalHash = hashBytes(new Uint8Array(originalBytes))
        const settingsKey = JSON.stringify({
          crop: el.crop ?? null,
          width: el.width ?? null,
          naturalWidth: el.naturalWidth ?? null,
          compression: pdfOptions?.imageCompression ?? null,
        })
        const cacheKey = `image:${nodeKey}:${originalHash}:${hashString(settingsKey)}`
        const cachedMedia = getProcessedMedia(cacheKey)
        if (cachedMedia) {
          const id = mediaId("img", nodeKey, hashString(cacheKey))
          images.push({ id, file: cachedMedia.file })
          el._imageId = id
          el._ext = cachedMedia.ext
          if (Array.isArray(el.children)) el.children = await Promise.all(el.children.map((child, index) => processNode(child, `${path}.${index}`)))
          return el
        }
        if (el.crop && typeof (el.crop as any).x === "number") {
          try {
            const cropped = await applyImageCrop(file, el.crop as any)
            if (cropped !== file) file = cropped
          } catch (e) {
            logger.warn(`[typst-media] crop failed: ${e instanceof Error ? e.message : String(e)}`)
          }
        }
        throwIfAborted(signal)

        if (pdfOptions?.imageCompression?.enabled) {
          const comp = pdfOptions.imageCompression
          const contentArea = getContentArea(pdfOptions)
          const level = comp.level ?? 70
          const quality = qualityFromLevel(level, file.size)
          try {
            const pct = parseFloat(String(el.width || "100").replace("%", ""))
            const targetWidth = getTargetWidth(
              Number.isFinite(pct) && pct > 0 ? pct : 100,
              (el.naturalWidth as number) || 1200,
              contentArea.width,
            )
            const compressed = await compressImage(file, { maxWidth: targetWidth, quality })
            throwIfAborted(signal)
            if (compressed.size < file.size) file = compressed
          } catch {
            // Keep original
          }
        }

        const ext = file.name.split(".").pop() || "png"
        const id = mediaId("img", nodeKey, hashString(`${cacheKey}:${file.size}:${file.type}`))
        images.push({ id, file })
        rememberMedia(cacheKey, { file, ext })
        el._imageId = id
        el._ext = ext
      }
    } else if (el.type === "mermaid") {
      const source = typeof el.source === "string" ? el.source.trim() : ""
      if (source) {
        try {
          const mermaidKey = `mermaid:${nodeKey}:${hashString(`${source}:${String(el.theme ?? "")}`)}`
          const cachedMedia = getProcessedMedia(mermaidKey)
          if (cachedMedia) {
            const id = mediaId("mermaid", nodeKey, hashString(mermaidKey))
            images.push({ id, file: cachedMedia.file })
            el._imageId = id
            el._ext = cachedMedia.ext
            return el
          }
          const rendered = await renderMermaid(source, el.theme as any)
          throwIfAborted(signal)
          let file: File
          let ext = "svg"
          if (containsForeignObject(rendered.svg)) {
            try {
              const pngBlob = await svgToPngBlob(rendered.svg, { whiteBackground: false })
              file = new File([pngBlob], "diagram.png", { type: "image/png" })
              ext = "png"
            } catch {
              file = mermaidSvgToFile(rendered.svg)
            }
          } else {
            file = mermaidSvgToFile(rendered.svg)
          }
          const id = mediaId("mermaid", nodeKey, hashString(mermaidKey))
          images.push({ id, file })
          rememberMedia(mermaidKey, { file, ext })
          el._imageId = id
          el._ext = ext
        } catch (e) {
          logger.warn(`[typst-media] mermaid render error: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    } else if (el.type === "drawing") {
      const strokes = el.strokes
      if (Array.isArray(strokes) && strokes.length > 0) {
        try {
          const drawingKey = `drawing:${nodeKey}:${hashString(JSON.stringify(strokes))}`
          const cachedMedia = getProcessedMedia(drawingKey)
          if (cachedMedia) {
            const id = mediaId("drawing", nodeKey, hashString(drawingKey))
            images.push({ id, file: cachedMedia.file })
            el._imageId = id
            el._ext = cachedMedia.ext
            return el
          }
          let file: File
          let ext = "svg"
          if (hasEraseStrokes(strokes)) {
            file = await rasterizeDrawingToPng(strokes)
            ext = "png"
          } else {
            const rendered = renderDrawingSvg(strokes)
            file = drawingSvgToFile(rendered.svg)
          }
          const id = mediaId("drawing", nodeKey, hashString(drawingKey))
          images.push({ id, file })
          rememberMedia(drawingKey, { file, ext })
          el._imageId = id
          el._ext = ext
        } catch (e) {
          logger.warn(`[typst-media] drawing render error: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }

    if (Array.isArray(el.children)) {
      el.children = await Promise.all(el.children.map((child, index) => processNode(child, `${path}.${index}`)))
    }

    return el
  }

  const processedValue = (await Promise.all(value.map((node, index) => processNode(node, String(index))))) as Value
  return { processedValue, images }
}
