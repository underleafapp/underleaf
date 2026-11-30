import type { Value } from "platejs"
import { applyImageCrop, compressImage, getTargetWidth, qualityFromLevel } from "@/lib/image-compression"
import { getContentArea } from "@underleaf/document-export/page-geometry"
import { resolveTheme } from "@underleaf/document-core/theme"
import { logger } from "@/lib/client-logger"
import type { PublishingSettings } from "@/editor/document/schema"
import type { CropRect } from "@/lib/image-compression"
import type { AssetManifest, ResolvedAsset } from "./types"
import {
  fingerprintFile,
  getProcessedMedia,
  mediaId,
  rememberMedia,
  sha256,
} from "./media-cache"
import { resolveImageFile, throwIfAborted } from "./media-fetch"
import { discoverMediaNodes } from "./media-discovery"
import { mapWithConcurrency } from "./media-concurrency"
import { renderDrawingAsset, renderMermaidAsset } from "./media-render"

export { resetProcessedMediaCache } from "./media-cache"

export interface ResolvePlateMediaResult {
  assetManifest: AssetManifest
  images: Array<{ id: string; file: File }>
}

const MAX_MEDIA_BYTES = 25 * 1024 * 1024

function isCropRect(value: unknown): value is CropRect {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const crop = value as Record<string, unknown>
  return ["x", "y", "width", "height"].every((key) => {
    const coordinate = crop[key]
    return typeof coordinate === "number" && Number.isFinite(coordinate)
  })
}

export async function resolvePlateMedia(
  value: Value,
  publishing?: Partial<PublishingSettings>,
  signal?: AbortSignal,
): Promise<ResolvePlateMediaResult> {
  throwIfAborted(signal)
  const images: Array<{ id: string; file: File }> = []
  const byNodeId = new Map<string, ResolvedAsset>()
  const discovery = discoverMediaNodes(value)
  const diagnostics = discovery.diagnostics
  if (discovery.stopped) return { assetManifest: { byNodeId, diagnostics, transferables: [] }, images }
  const mediaNodes = discovery.nodes

  const addAsset = (nodeId: string, id: string, file: File, ext: string) => {
    byNodeId.set(nodeId, { id, file, ext })
    images.push({ id, file })
  }

  async function processNode(el: Record<string, unknown>, path: string): Promise<void> {
    throwIfAborted(signal)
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
          return
        }
        if (isCropRect(el.crop)) {
          try {
            const cropped = await applyImageCrop(file, el.crop)
            if (cropped !== file) file = cropped
          } catch (e) {
            logger.warn(`[print-media] crop failed: ${e instanceof Error ? e.message : String(e)}`)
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
          // The document's look is part of the key: a default-theme diagram takes its colors and font.
          const look = JSON.stringify([resolveTheme(publishing), publishing?.fontFamily ?? null])
          const mermaidKey = `mermaid:${nodeKey}:${await sha256(`${source}:${String(el.theme ?? "")}:${look}`)}`
          const cachedMedia = getProcessedMedia(mermaidKey)
          if (cachedMedia) {
            const id = mediaId("mermaid", nodeKey, await sha256(mermaidKey))
            addAsset(nodeKey, id, cachedMedia.file, cachedMedia.ext)
              return
          }
          const { file, ext } = await renderMermaidAsset(source, el.theme, publishing ?? {}, signal)
          const id = mediaId("mermaid", nodeKey, await sha256(mermaidKey))
          addAsset(nodeKey, id, file, ext)
          rememberMedia(mermaidKey, { file, ext })
        } catch (e) {
          logger.warn(`[print-media] mermaid render error: ${e instanceof Error ? e.message : String(e)}`)
          diagnostics.push({ severity: "error", phase: "assets", blockId: nodeKey, message: `Mermaid block ${nodeKey} could not be rendered: ${e instanceof Error ? e.message : String(e)}` })
        }
      }
    } else {
      // Discovery yields only img, mermaid and drawing nodes, so this is a drawing.
      const strokes = el.strokes
      if (Array.isArray(strokes) && strokes.length > 0) {
        try {
          // Default-ink strokes take the page's ink, so the theme is part of the key.
          const ink = resolveTheme(publishing).ink
          const drawingKey = `drawing:${nodeKey}:${ink}:${await sha256(JSON.stringify(strokes))}`
          const cachedMedia = getProcessedMedia(drawingKey)
          if (cachedMedia) {
            const id = mediaId("drawing", nodeKey, await sha256(drawingKey))
            addAsset(nodeKey, id, cachedMedia.file, cachedMedia.ext)
              return
          }
          const { file, ext } = await renderDrawingAsset(strokes, ink)
          const id = mediaId("drawing", nodeKey, await sha256(drawingKey))
          addAsset(nodeKey, id, file, ext)
          rememberMedia(drawingKey, { file, ext })
        } catch (e) {
          logger.warn(`[print-media] drawing render error: ${e instanceof Error ? e.message : String(e)}`)
          diagnostics.push({ severity: "error", phase: "assets", blockId: nodeKey, message: `Drawing block ${nodeKey} could not be rendered: ${e instanceof Error ? e.message : String(e)}` })
        }
      }
    }


  }

  await mapWithConcurrency(mediaNodes.reverse(), ({ node, path }) => processNode(node, path))
  throwIfAborted(signal)
  return { assetManifest: { byNodeId, diagnostics, transferables: [] }, images }
}
