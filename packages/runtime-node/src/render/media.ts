import { createHash } from "node:crypto"
import type { DocumentAsset, OperationContext } from "@underleaf/application-core/render"
import { getTargetWidth, qualityFromLevel } from "@underleaf/document-export/image-settings"
import { hasEraseStrokes, renderDrawingSvg } from "@underleaf/document-export/drawing"
import { getContentArea } from "@underleaf/document-export/page-geometry"
import type { PublishingSettings } from "@underleaf/document-core/schema"
import { RuntimeError } from "../errors"
import { normalizeDocumentAssets, normalizeImageBytes } from "../assets/normalize"
import type { HeadlessMermaidRenderer, MermaidStyle } from "./mermaid"
import { resolveTheme } from "@underleaf/document-core/theme"
import { resolveFontFamily } from "@underleaf/document-export/fonts"

/** The native canvas is costly to load, so documents without images or charts never pay for it. */
let nativeCanvas: Promise<typeof import("@napi-rs/canvas")> | undefined
const canvasModule = () => nativeCanvas ??= import("@napi-rs/canvas")

export interface PreparedMediaAsset {
  nodeId: string
  assetId: string
  extension: string
  mimeType: string
  bytes: Uint8Array
}

export interface PrepareMediaOptions {
  assets: readonly DocumentAsset[]
  content: readonly unknown[]
  publishing: PublishingSettings
  fontDirectory?: string
  fontFamily?: string
  mermaid: HeadlessMermaidRenderer
  context?: OperationContext
  /**
   * The print engine (PDF and PNG) draws charts as inline SVG itself and shows
   * drawings, eraser masks included, as SVG. Set this for it so charts are not
   * rasterized and drawings stay vector. DOCX and HTML exports leave it off.
   */
  vectorFigures?: boolean
}

const MAX_ASSET_COUNT = 100
const MAX_ASSET_BYTES = 25 * 1024 * 1024
const MAX_TOTAL_ASSET_BYTES = 128 * 1024 * 1024
const SVG_RASTER_SCALE = 2
const DRAWING_WIDTH = 800
const DRAWING_HEIGHT = 600
const HASH_RE = /^[a-f\d]{64}$/i

const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/svg+xml": "svg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/bmp": "bmp",
  "image/tiff": "tiff",
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function imageNodes(content: readonly unknown[]): Map<string, Record<string, unknown>> {
  const nodes = new Map<string, Record<string, unknown>>()
  const stack = [...content]
  while (stack.length > 0) {
    const node = record(stack.pop())
    if (!node) continue
    if (typeof node.id === "string" && typeof node.type === "string") nodes.set(node.id, node)
    if (Array.isArray(node.children)) stack.push(...node.children)
  }
  return nodes
}

/** Validate a captured asset manifest before any serializer can expose it. */
export function validateDocumentAssets(
  assets: readonly DocumentAsset[],
  content: readonly unknown[],
): void {
  if (assets.length > MAX_ASSET_COUNT) throw new RuntimeError("INVALID_INPUT", `A document may contain at most ${MAX_ASSET_COUNT} render assets.`)
  const nodes = imageNodes(content)
  const seenNodeIds = new Set<string>()
  const seenAssetIds = new Set<string>()
  let totalBytes = 0

  for (const asset of assets) {
    if (!asset.nodeId || seenNodeIds.has(asset.nodeId)) {
      throw new RuntimeError("INVALID_INPUT", `Render asset node id ${asset.nodeId || "(empty)"} is duplicated or empty.`)
    }
    if (!asset.assetId || asset.assetId.length > 500 || seenAssetIds.has(asset.assetId)) {
      throw new RuntimeError("INVALID_INPUT", `Render asset id for node ${asset.nodeId} is duplicated, empty, or too long.`)
    }
    seenNodeIds.add(asset.nodeId)
    seenAssetIds.add(asset.assetId)

    if (!(asset.bytes instanceof Uint8Array) || asset.bytes.byteLength === 0 || asset.bytes.byteLength > MAX_ASSET_BYTES) {
      throw new RuntimeError("INVALID_INPUT", `Render asset ${asset.nodeId} must contain between 1 byte and 25 MiB.`)
    }
    totalBytes += asset.bytes.byteLength
    if (totalBytes > MAX_TOTAL_ASSET_BYTES) throw new RuntimeError("INVALID_INPUT", "Render assets exceed the 128 MiB input limit.")

    const expectedHash = normalizedHash(asset.sha256)
    if (!HASH_RE.test(expectedHash) || hashBytes(asset.bytes) !== expectedHash.toLowerCase()) {
      throw new RuntimeError("ASSET_MISSING", `Render asset ${asset.nodeId} does not match its declared SHA-256 digest.`)
    }
    const node = nodes.get(asset.nodeId)
    if (!node || node.type !== "img") {
      throw new RuntimeError("INVALID_INPUT", `Render asset ${asset.nodeId} must refer to an image node in the captured document.`)
    }
    extensionForMimeType(asset.mimeType)
    if (asset.width !== undefined && (!Number.isFinite(asset.width) || asset.width <= 0)) {
      throw new RuntimeError("INVALID_INPUT", `Render asset ${asset.nodeId} has an invalid width.`)
    }
    if (asset.height !== undefined && (!Number.isFinite(asset.height) || asset.height <= 0)) {
      throw new RuntimeError("INVALID_INPUT", `Render asset ${asset.nodeId} has an invalid height.`)
    }
  }
}

function extensionForMimeType(mimeType: string): string {
  const extension = MIME_EXTENSIONS[mimeType.toLowerCase()]
  if (!extension) throw new RuntimeError("CAPABILITY_UNAVAILABLE", `Images with MIME type ${mimeType} cannot be rendered.`)
  return extension
}

function normalizedHash(value: string): string {
  return value.startsWith("sha256:") ? value.slice("sha256:".length) : value
}

function hashBytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex")
}

function safeAssetId(nodeId: string, hash: string): string {
  const safeNodeId = nodeId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48) || "asset"
  return `${safeNodeId}_${hash.slice(0, 24)}`
}

function validCrop(value: unknown): value is { x: number; y: number; width: number; height: number } {
  const crop = record(value)
  if (!crop) return false
  return [crop.x, crop.y, crop.width, crop.height].every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate))
}

function mimeForCanvas(mimeType: string): "image/png" | "image/jpeg" | "image/webp" {
  return mimeType === "image/jpeg" || mimeType === "image/jpg"
    ? "image/jpeg"
    : mimeType === "image/webp" ? "image/webp" : "image/png"
}

async function cropImage(asset: PreparedMediaAsset, node: Record<string, unknown>): Promise<PreparedMediaAsset> {
  if (!validCrop(node.crop) || asset.mimeType === "image/svg+xml" || asset.mimeType === "image/gif") return asset
  const { createCanvas, loadImage } = await canvasModule()
  const image = await loadImage(Buffer.from(asset.bytes))
  const crop = node.crop
  const x = Math.max(0, Math.min(1, crop.x))
  const y = Math.max(0, Math.min(1, crop.y))
  const width = Math.max(0, Math.min(1 - x, crop.width))
  const height = Math.max(0, Math.min(1 - y, crop.height))
  const sx = Math.round(x * image.width)
  const sy = Math.round(y * image.height)
  const sw = Math.round(width * image.width)
  const sh = Math.round(height * image.height)
  if (sw <= 0 || sh <= 0) return asset

  const canvas = createCanvas(sw, sh)
  const context = canvas.getContext("2d")
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = "high"
  context.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh)
  const mimeType = mimeForCanvas(asset.mimeType)
  const bytes = mimeType === "image/png"
    ? canvas.toBuffer("image/png")
    : canvas.toBuffer(mimeType, 0.92)
  canvas.width = 0
  canvas.height = 0
  return {
    ...asset,
    bytes: Uint8Array.from(bytes),
    mimeType,
    extension: mimeType === "image/jpeg" ? "jpg" : mimeType.slice("image/".length),
  }
}

async function compressImage(
  asset: PreparedMediaAsset,
  node: Record<string, unknown>,
  publishing: PublishingSettings,
): Promise<PreparedMediaAsset> {
  const settings = record(publishing.imageCompression)
  if (settings?.enabled !== true || asset.mimeType === "image/svg+xml" || asset.mimeType === "image/gif") return asset

  try {
    const { createCanvas, loadImage } = await canvasModule()
    const image = await loadImage(Buffer.from(asset.bytes))
    const level = typeof settings.level === "number" && Number.isFinite(settings.level) ? settings.level : 70
    const displayWidth = typeof node.width === "number"
      ? node.width
      : typeof node.width === "string" ? Number.parseFloat(node.width.replace("%", "")) : 100
    const width = getTargetWidth(
      Number.isFinite(displayWidth) && displayWidth > 0 ? displayWidth : 100,
      typeof node.naturalWidth === "number" && node.naturalWidth > 0 ? node.naturalWidth : image.width,
      getContentArea(publishing).width,
    )
    const scale = Math.min(1, width / image.width)
    const outputWidth = Math.max(1, Math.round(image.width * scale))
    const outputHeight = Math.max(1, Math.round(image.height * scale))
    const canvas = createCanvas(outputWidth, outputHeight)
    const context = canvas.getContext("2d")
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = "high"
    context.drawImage(image, 0, 0, outputWidth, outputHeight)
    const mimeType = mimeForCanvas(asset.mimeType)
    const quality = qualityFromLevel(level, asset.bytes.byteLength)
    const bytes = mimeType === "image/png"
      ? canvas.toBuffer("image/png")
      : canvas.toBuffer(mimeType, quality)
    canvas.width = 0
    canvas.height = 0
    if (bytes.byteLength >= asset.bytes.byteLength) return asset
    return {
      ...asset,
      bytes: Uint8Array.from(bytes),
      mimeType,
      extension: mimeType === "image/jpeg" ? "jpg" : mimeType.slice("image/".length),
    }
  } catch {
    // The editor's image-compression path keeps the original when a decode or
    // canvas operation fails; the headless adapter follows the same policy.
    return asset
  }
}

/** Eraser strokes are SVG masks; only exporters without full SVG support need them flattened to PNG. */
async function drawingAsset(nodeId: string, node: Record<string, unknown>, vector: boolean, ink: string): Promise<PreparedMediaAsset> {
  const strokes = Array.isArray(node.strokes) ? node.strokes : []
  const svg = renderDrawingSvg(strokes, undefined, { ink }).svg
  if (vector || !hasEraseStrokes(strokes)) {
    const bytes = new TextEncoder().encode(svg)
    return { nodeId, assetId: safeAssetId(nodeId, hashBytes(bytes)), extension: "svg", mimeType: "image/svg+xml", bytes }
  }
  const { createCanvas, loadImage } = await canvasModule()
  const canvas = createCanvas(DRAWING_WIDTH * SVG_RASTER_SCALE, DRAWING_HEIGHT * SVG_RASTER_SCALE)
  const context = canvas.getContext("2d")
  const image = await loadImage(Buffer.from(svg))
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const bytes = Uint8Array.from(canvas.toBuffer("image/png"))
  canvas.width = 0
  canvas.height = 0
  return { nodeId, assetId: safeAssetId(nodeId, hashBytes(bytes)), extension: "png", mimeType: "image/png", bytes }
}

const hexOf = (color: string): string => /^#[0-9a-f]{6}$/i.test(color) ? color : "#333333"

function mermaidStyleOf(publishing: PublishingSettings, fontFamily?: string): MermaidStyle {
  const theme = resolveTheme(publishing)
  const family = resolveFontFamily(fontFamily) ?? theme.bodyFamily
  return {
    fontFamily: `"${family}", sans-serif`, ink: hexOf(theme.ink), muted: hexOf(theme.muted), accent: hexOf(theme.accent),
    accentSoft: hexOf(theme.accentSoft), surface: hexOf(theme.bg), rule: hexOf(theme.rule), fill: hexOf(theme.fill), radius: theme.radius,
  }
}

async function diagramAsset(
  nodeId: string,
  node: Record<string, unknown>,
  mermaid: HeadlessMermaidRenderer,
  context?: OperationContext,
  style?: MermaidStyle,
): Promise<PreparedMediaAsset> {
  // A diagram with no explicit Mermaid theme takes the document's look.
  const themed = node.theme === undefined || node.theme === "default" ? style : undefined
  const rendered = await mermaid.render(typeof node.source === "string" ? node.source : "", node.theme, context, themed)
  const extension = extensionForMimeType(rendered.mimeType)
  return {
    nodeId,
    assetId: safeAssetId(nodeId, hashBytes(rendered.bytes)),
    extension,
    mimeType: rendered.mimeType,
    bytes: rendered.bytes,
  }
}

/** Validate byte assets, then reproduce the editor's crop/compression/media preparation rules. */
export async function prepareMediaAssets(options: PrepareMediaOptions): Promise<readonly PreparedMediaAsset[]> {
  const { assets, context, content, mermaid, publishing, fontDirectory, fontFamily, vectorFigures = false } = options
  const normalizedAssets = await normalizeDocumentAssets(assets, context)
  validateDocumentAssets(normalizedAssets, content)
  const nodes = imageNodes(content)
  const byNodeId = new Map<string, PreparedMediaAsset>()

  for (const asset of normalizedAssets) {
    if (context?.signal?.aborted) {
      throw new RuntimeError("CANCELLED", "Media preparation was cancelled.", { cause: context.signal.reason })
    }
    const expectedHash = normalizedHash(asset.sha256)
    const node = nodes.get(asset.nodeId)
    if (!node) throw new RuntimeError("INVALID_INPUT", `Render asset ${asset.nodeId} is missing from the validated document.`)
    const extension = extensionForMimeType(asset.mimeType)
    let prepared: PreparedMediaAsset = {
      nodeId: asset.nodeId,
      assetId: safeAssetId(asset.nodeId, expectedHash),
      extension,
      mimeType: asset.mimeType.toLowerCase(),
      bytes: Uint8Array.from(asset.bytes),
    }
    if (node.type === "img") {
      try {
        prepared = await cropImage(prepared, node)
      } catch {
        // Match the browser media resolver: failed image crops keep source bytes.
      }
      prepared = await compressImage(prepared, node, publishing)
      const transformedHash = hashBytes(prepared.bytes)
      prepared = { ...prepared, assetId: safeAssetId(asset.nodeId, transformedHash) }
    }
    byNodeId.set(asset.nodeId, prepared)
  }

  for (const [nodeId, node] of nodes) {
    if (byNodeId.has(nodeId)) continue
    if (node.type === "mermaid" && typeof node.source === "string" && node.source.trim()) {
      const prepared = await diagramAsset(nodeId, node, mermaid, context, mermaidStyleOf(publishing, fontFamily))
      byNodeId.set(nodeId, prepared)
      continue
    }
    if (node.type === "drawing" && Array.isArray(node.strokes) && node.strokes.length > 0) {
      const prepared = await drawingAsset(nodeId, node, vectorFigures, hexOf(resolveTheme(publishing).ink))
      byNodeId.set(nodeId, prepared)
      continue
    }
    if (node.type === "barchart") {
      if (vectorFigures) continue
      if (!fontDirectory) throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The pinned font catalog is required to render charts.")
      const { renderChartPng } = await import("./chart")
      const bytes = await renderChartPng(node, fontDirectory, fontFamily, resolveTheme(publishing))
      if (bytes) {
        byNodeId.set(nodeId, {
          nodeId,
          assetId: safeAssetId(nodeId, hashBytes(bytes)),
          extension: "png",
          mimeType: "image/png",
          bytes,
        })
      }
      continue
    }
    if (node.type === "img" && (typeof node.url === "string" && node.url.trim() || typeof node.imageUrl === "string" && node.imageUrl.trim())) {
      throw new RuntimeError("ASSET_MISSING", `Image ${nodeId} has a URL but no byte asset in the render capture.`)
    }
  }
  return [...byNodeId.values()]
}

/** DOCX media readers are inconsistent for SVG, GIF, and WebP; normalize them to the supported PNG interchange format. */
export async function normalizeMediaAssetsForDocx(
  assets: readonly PreparedMediaAsset[],
  context?: OperationContext,
): Promise<PreparedMediaAsset[]> {
  const normalized: PreparedMediaAsset[] = []
  for (const asset of assets) {
    if (context?.signal?.aborted) {
      throw new RuntimeError("CANCELLED", "DOCX media preparation was cancelled.", { cause: context.signal.reason })
    }
    if (asset.mimeType === "image/png" || asset.mimeType === "image/jpeg") {
      normalized.push(asset)
      continue
    }
    const image = await normalizeImageBytes(asset.bytes, asset.mimeType, `${asset.nodeId}.${asset.extension}`, context)
    const hash = hashBytes(image.bytes)
    normalized.push({
      nodeId: asset.nodeId,
      assetId: safeAssetId(asset.nodeId, hash),
      extension: "png",
      mimeType: "image/png",
      bytes: image.bytes,
    })
  }
  return normalized
}
