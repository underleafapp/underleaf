import type { Value } from "platejs"
import { containsForeignObject, mermaidSvgToFile, renderMermaid, svgToPngBlob } from "@/lib/mermaid"
import { drawingSvgToFile, hasEraseStrokes, rasterizeDrawingToPng, renderDrawingSvg } from "@/lib/drawing"
import { applyImageCrop, compressImage, getTargetWidth, qualityFromLevel } from "@/lib/image-compression"
import { getContentArea } from "./settings"
import { logger } from "@/lib/client-logger"
import type { TypstDiagnostic } from "@/lib/compile-errors"
import type { PublishingSettings } from "@/editor/document/schema"

export interface ResolvedTypstMedia {
  id: string
  file: File
  ext: string
}

export interface ResolvePlateMediaResult {
  processedValue: Value
  images: Array<{ id: string; file: File }>
  diagnostics: TypstDiagnostic[]
}

interface RemoteCacheEntry { promise: Promise<File | null>; touchedAt: number; bytes: number }
const remoteFileCache = new Map<string, RemoteCacheEntry>()
const processedMediaCache = new Map<string, { file: File; ext: string }>()
const MEDIA_CACHE_LIMIT = 64
const MEDIA_CACHE_BYTES = 32 * 1024 * 1024
const REMOTE_CACHE_TTL_MS = 10 * 60 * 1000
const MAX_MEDIA_BYTES = 25 * 1024 * 1024
const MAX_MEDIA_COUNT = 100
let processedMediaBytes = 0
const fileHashCache = new WeakMap<File, Promise<string>>()

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Compilation aborted", "AbortError")
}

async function mapWithConcurrency<T, R>(items: T[], worker: (item: T, index: number) => Promise<R>, limit = 3): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const run = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await worker(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
  return results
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
  const previous = processedMediaCache.get(key)
  if (previous) processedMediaBytes -= previous.file.size
  processedMediaCache.delete(key)
  processedMediaCache.set(key, value)
  processedMediaBytes += value.file.size
  while (processedMediaCache.size > MEDIA_CACHE_LIMIT || processedMediaBytes > MEDIA_CACHE_BYTES) {
    const oldest = processedMediaCache.keys().next().value as string
    const removed = processedMediaCache.get(oldest)
    processedMediaCache.delete(oldest)
    processedMediaBytes -= removed?.file.size ?? 0
  }
}

async function fingerprintFile(file: File): Promise<string> {
  const cached = fileHashCache.get(file)
  if (cached) return cached
  const hash = file.arrayBuffer().then((bytes) => hashBytes(new Uint8Array(bytes)))
  fileHashCache.set(file, hash)
  return hash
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
  if (cached && Date.now() - cached.touchedAt < REMOTE_CACHE_TTL_MS) {
    cached.touchedAt = Date.now()
    return cached.promise
  }
  if (cached) remoteFileCache.delete(url)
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
  const entry: RemoteCacheEntry = { promise: load, touchedAt: Date.now(), bytes: 0 }
  remoteFileCache.set(url, entry)
  const file = await load
  if (file) {
    entry.bytes = file.size
    while (remoteFileCache.size > 32 || [...remoteFileCache.values()].reduce((total, item) => total + item.bytes, 0) > MEDIA_CACHE_BYTES) {
      const oldest = remoteFileCache.keys().next().value
      if (oldest === undefined || oldest === url) break
      remoteFileCache.delete(oldest)
    }
  }
  if (!file) remoteFileCache.delete(url)
  return file
}

export async function resolvePlateMedia(
  value: Value,
  publishing?: Partial<PublishingSettings>,
  signal?: AbortSignal,
): Promise<ResolvePlateMediaResult> {
  const images: Array<{ id: string; file: File }> = []
  const diagnostics: TypstDiagnostic[] = []

  async function processNode(node: unknown, path: string): Promise<unknown> {
    throwIfAborted(signal)
    if (!node || typeof node !== "object") return node
    const el = { ...(node as Record<string, unknown>) }
    const nodeKey = typeof el.id === "string" && el.id.trim() ? el.id.trim() : path

    if (el.type === "img" || el.type === "image") {
      let file = await resolveImageFile(el, signal)
      const hasReference = (typeof el.file === "object" && el.file !== null) || typeof el.url === "string" || typeof el.imageUrl === "string"
      if (!file && hasReference) {
        diagnostics.push({ severity: "error", message: `Image block ${nodeKey} could not be loaded. Check that the file is still available and try again.` })
      }
      if (file) {
        if (file.size > MAX_MEDIA_BYTES) {
          diagnostics.push({ severity: "error", message: `Image block ${nodeKey} is too large (${Math.ceil(file.size / 1024 / 1024)} MB). The maximum is 25 MB.` })
          file = null
        }
      }
      if (file) {
        if (images.length >= MAX_MEDIA_COUNT) {
          diagnostics.push({ severity: "error", message: `The document contains more than ${MAX_MEDIA_COUNT} media assets.` })
          file = null
        }
      }
      if (file) {
        throwIfAborted(signal)
        const originalHash = await fingerprintFile(file)
        throwIfAborted(signal)
        const settingsKey = JSON.stringify({
          crop: el.crop ?? null,
          width: el.width ?? null,
          naturalWidth: el.naturalWidth ?? null,
          compression: publishing?.imageCompression ?? null,
        })
        const cacheKey = `image:${nodeKey}:${originalHash}:${hashString(settingsKey)}`
        const cachedMedia = getProcessedMedia(cacheKey)
        if (cachedMedia) {
          const id = mediaId("img", nodeKey, hashString(cacheKey))
          images.push({ id, file: cachedMedia.file })
          el._imageId = id
          el._ext = cachedMedia.ext
          if (Array.isArray(el.children)) el.children = await mapWithConcurrency(el.children, (child, index) => processNode(child, `${path}.${index}`))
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

        const imageCompression = publishing?.imageCompression as { enabled?: boolean; level?: number } | undefined
        if (imageCompression?.enabled) {
          const comp = imageCompression
          const contentArea = getContentArea(publishing)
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
            if (Array.isArray(el.children)) el.children = await mapWithConcurrency(el.children, (child, index) => processNode(child, `${path}.${index}`))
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
          diagnostics.push({ severity: "error", message: `Mermaid block ${nodeKey} could not be rendered: ${e instanceof Error ? e.message : String(e)}` })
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
            if (Array.isArray(el.children)) el.children = await mapWithConcurrency(el.children, (child, index) => processNode(child, `${path}.${index}`))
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
          diagnostics.push({ severity: "error", message: `Drawing block ${nodeKey} could not be rendered: ${e instanceof Error ? e.message : String(e)}` })
        }
      }
    }

    if (Array.isArray(el.children)) {
      el.children = await mapWithConcurrency(el.children, (child, index) => processNode(child, `${path}.${index}`))
    }

    return el
  }

  const processedValue = (await mapWithConcurrency(value, (node, index) => processNode(node, String(index)))) as Value
  return { processedValue, images, diagnostics }
}
