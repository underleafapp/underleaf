import type { Value } from "platejs"
import { containsForeignObject, mermaidSvgToFile, renderMermaid, svgToPngBlob } from "@/lib/mermaid"
import { drawingSvgToFile, hasEraseStrokes, rasterizeDrawingToPng, renderDrawingSvg } from "@/lib/drawing"
import { applyImageCrop, compressImage, getTargetWidth, qualityFromLevel } from "@/lib/image-compression"
import { getContentArea } from "./settings"
import { logger } from "@/lib/client-logger"
import type { TypstDiagnostic } from "@/lib/compile-errors"
import type { PublishingSettings } from "@/editor/document/schema"
import type { AssetManifest, ResolvedAsset } from "./types"

export interface ResolvePlateMediaResult {
  assetManifest: AssetManifest
  images: Array<{ id: string; file: File }>
}

interface RemoteCacheEntry { promise: Promise<File | null>; touchedAt: number; bytes: number }
const remoteFileCache = new Map<string, RemoteCacheEntry>()
const processedMediaCache = new Map<string, { file: File; ext: string }>()
const MEDIA_CACHE_LIMIT = 64
const MEDIA_CACHE_BYTES = 32 * 1024 * 1024
const REMOTE_CACHE_TTL_MS = 10 * 60 * 1000
const MAX_MEDIA_BYTES = 25 * 1024 * 1024
const MAX_MEDIA_COUNT = 100
const MAX_MEDIA_NODES = 10_000
const MAX_MEDIA_DEPTH = 100
let processedMediaBytes = 0
const fileHashCache = new WeakMap<File, Promise<string>>()

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Compilation aborted", "AbortError")
}

function waitForMedia<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Compilation aborted", "AbortError"))
    signal.addEventListener("abort", onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort))
    if (signal.aborted) onAbort()
  })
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

async function sha256(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value)
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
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

export function resetProcessedMediaCache(): void {
  remoteFileCache.clear()
  processedMediaCache.clear()
  processedMediaBytes = 0
}

async function fingerprintFile(file: File): Promise<string> {
  const cached = fileHashCache.get(file)
  if (cached) return cached
  const hash = file.arrayBuffer().then((bytes) => sha256(new Uint8Array(bytes)))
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
  const isBlob = url.startsWith("blob:")
  if (!isBlob) {
    const cached = remoteFileCache.get(url)
    if (cached && Date.now() - cached.touchedAt < REMOTE_CACHE_TTL_MS) {
      cached.touchedAt = Date.now()
      return waitForMedia(cached.promise, signal)
    }
    if (cached) remoteFileCache.delete(url)
  }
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
        const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
        if (!res.ok) return null
        const blob = await res.blob()
        const ext = blob.type.split("/")[1]?.split("+")[0] || "png"
        return new File([blob], `image.${ext}`, { type: blob.type })
      } catch {
        return null
      }
    }
    return null
  })()
  const entry: RemoteCacheEntry | undefined = !isBlob ? { promise: load, touchedAt: Date.now(), bytes: 0 } : undefined
  if (entry) remoteFileCache.set(url, entry)
  const trackedLoad = load.then((file) => {
    if (file && entry) {
      entry.bytes = file.size
      while (remoteFileCache.size > 32 || [...remoteFileCache.values()].reduce((total, item) => total + item.bytes, 0) > MEDIA_CACHE_BYTES) {
        const oldest = remoteFileCache.keys().next().value
        if (oldest === undefined) break
        remoteFileCache.delete(oldest)
      }
    }
    if (!file && remoteFileCache.get(url) === entry) remoteFileCache.delete(url)
    return file
  })
  if (entry) entry.promise = trackedLoad
  return waitForMedia(trackedLoad, signal)
}

export async function resolvePlateMedia(
  value: Value,
  publishing?: Partial<PublishingSettings>,
  signal?: AbortSignal,
): Promise<ResolvePlateMediaResult> {
  throwIfAborted(signal)
  const images: Array<{ id: string; file: File }> = []
  const diagnostics: TypstDiagnostic[] = []
  const byNodeId = new Map<string, ResolvedAsset>()

  // Validate the whole tree iteratively before starting any fetch, decode,
  // Mermaid render, or recursive worker fan-out. This is deliberately a
  // preflight rather than a counter inside processNode: once one branch has
  // started, a hostile sibling tree can already have created thousands of
  // requests/promises.
  const pending: Array<{ node: unknown; depth: number; path: string }> = value.map((node, index) => ({
    node,
    depth: 0,
    path: String(index),
  }))
  const mediaNodes: Array<{ node: Record<string, unknown>; path: string }> = []
  let nodeCount = 0
  let mediaCount = 0
  while (pending.length > 0) {
    const current = pending.pop()!
    nodeCount += 1
    if (nodeCount > MAX_MEDIA_NODES) {
      diagnostics.push({ severity: "error", phase: "assets", message: `The document contains more than ${MAX_MEDIA_NODES} nested nodes; media processing was stopped.` })
      return { assetManifest: { byNodeId, diagnostics, transferables: [] }, images }
    }
    if (current.depth > MAX_MEDIA_DEPTH) {
      diagnostics.push({ severity: "error", phase: "assets", message: `The document exceeds the maximum media nesting depth of ${MAX_MEDIA_DEPTH}.` })
      return { assetManifest: { byNodeId, diagnostics, transferables: [] }, images }
    }
    if (current.node && typeof current.node === "object") {
      const record = current.node as Record<string, unknown>
      if (record.type === "img" || record.type === "mermaid" || record.type === "drawing") {
        mediaNodes.push({ node: record, path: current.path })
        mediaCount += 1
        if (mediaCount > MAX_MEDIA_COUNT) {
          diagnostics.push({ severity: "error", phase: "assets", blockId: typeof record.id === "string" ? record.id : undefined, message: `The document contains more than ${MAX_MEDIA_COUNT} media assets.` })
          return { assetManifest: { byNodeId, diagnostics, transferables: [] }, images }
        }
      }
      if (Array.isArray(record.children)) {
        for (let index = record.children.length - 1; index >= 0; index--) {
          pending.push({ node: record.children[index], depth: current.depth + 1, path: `${current.path}.${index}` })
        }
      }
    }
  }

  const addAsset = (nodeId: string, id: string, file: File, ext: string) => {
    byNodeId.set(nodeId, { id, file, ext })
    images.push({ id, file })
  }

  async function processNode(node: unknown, path: string): Promise<unknown> {
    throwIfAborted(signal)
    if (!node || typeof node !== "object") return node
    const el = node as Record<string, unknown>
    const nodeKey = typeof el.id === "string" && el.id.trim() ? el.id : path

    if (el.type === "img") {
      let file = await resolveImageFile(el, signal)
      const hasReference = (typeof el.file === "object" && el.file !== null) ||
        (typeof el.url === "string" && el.url.trim().length > 0) ||
        (typeof el.imageUrl === "string" && el.imageUrl.trim().length > 0)
      if (!file && hasReference) {
        diagnostics.push({ severity: "error", phase: "assets", blockId: nodeKey, message: `Image block ${nodeKey} could not be loaded. Check that the file is still available and try again.` })
      }
      if (file) {
        if (file.size > MAX_MEDIA_BYTES) {
          diagnostics.push({ severity: "error", phase: "assets", blockId: nodeKey, message: `Image block ${nodeKey} is too large (${Math.ceil(file.size / 1024 / 1024)} MB). The maximum is 25 MB.` })
          file = null
        }
      }
      if (file) {
        if (images.length >= MAX_MEDIA_COUNT) {
          diagnostics.push({ severity: "error", phase: "assets", blockId: nodeKey, message: `The document contains more than ${MAX_MEDIA_COUNT} media assets.` })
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
          contentWidth: getContentArea(publishing).width,
        })
        const cacheKey = `image:${nodeKey}:${originalHash}:${await sha256(settingsKey)}`
        const cachedMedia = getProcessedMedia(cacheKey)
        if (cachedMedia) {
          const id = mediaId("img", nodeKey, await sha256(cacheKey))
          addAsset(nodeKey, id, cachedMedia.file, cachedMedia.ext)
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
        const id = mediaId("img", nodeKey, await sha256(`${cacheKey}:${file.size}:${file.type}`))
        addAsset(nodeKey, id, file, ext)
        rememberMedia(cacheKey, { file, ext })
      }
    } else if (el.type === "mermaid") {
      const source = typeof el.source === "string" ? el.source.trim() : ""
      if (source) {
        try {
          const mermaidKey = `mermaid:${nodeKey}:${await sha256(`${source}:${String(el.theme ?? "")}`)}`
          const cachedMedia = getProcessedMedia(mermaidKey)
          if (cachedMedia) {
            const id = mediaId("mermaid", nodeKey, await sha256(mermaidKey))
            addAsset(nodeKey, id, cachedMedia.file, cachedMedia.ext)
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
              throw new Error("The diagram contains HTML labels that could not be converted for PDF export.")
            }
          } else {
            file = mermaidSvgToFile(rendered.svg)
          }
          const id = mediaId("mermaid", nodeKey, await sha256(mermaidKey))
          addAsset(nodeKey, id, file, ext)
          rememberMedia(mermaidKey, { file, ext })
        } catch (e) {
          logger.warn(`[typst-media] mermaid render error: ${e instanceof Error ? e.message : String(e)}`)
          diagnostics.push({ severity: "error", phase: "assets", blockId: nodeKey, message: `Mermaid block ${nodeKey} could not be rendered: ${e instanceof Error ? e.message : String(e)}` })
        }
      }
    } else if (el.type === "drawing") {
      const strokes = el.strokes
      if (Array.isArray(strokes) && strokes.length > 0) {
        try {
          const drawingKey = `drawing:${nodeKey}:${await sha256(JSON.stringify(strokes))}`
          const cachedMedia = getProcessedMedia(drawingKey)
          if (cachedMedia) {
            const id = mediaId("drawing", nodeKey, await sha256(drawingKey))
            addAsset(nodeKey, id, cachedMedia.file, cachedMedia.ext)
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
          const id = mediaId("drawing", nodeKey, await sha256(drawingKey))
          addAsset(nodeKey, id, file, ext)
          rememberMedia(drawingKey, { file, ext })
        } catch (e) {
          logger.warn(`[typst-media] drawing render error: ${e instanceof Error ? e.message : String(e)}`)
          diagnostics.push({ severity: "error", phase: "assets", blockId: nodeKey, message: `Drawing block ${nodeKey} could not be rendered: ${e instanceof Error ? e.message : String(e)}` })
        }
      }
    }


    return el
  }

  await mapWithConcurrency(mediaNodes.reverse(), ({ node, path }) => processNode(node, path))
  throwIfAborted(signal)
  return { assetManifest: { byNodeId, diagnostics, transferables: [] }, images }
}
