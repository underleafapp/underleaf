import type { OperationContext, DocumentAsset } from "@underleaf/application-core/render"
import { fileDigest } from "../files/io"
import { RuntimeError } from "../errors"
import { runImportWorker } from "../import/worker-client"

const DIRECT_RENDER_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/svg+xml",
  "image/gif",
  "image/webp",
])
const MAX_SOURCE_BYTES = 100 * 1024 * 1024

export interface NormalizedImageBytes {
  bytes: Uint8Array
  mimeType: "image/png"
  width: number
  height: number
}

export function canRenderImageDirectly(mimeType: string): boolean {
  return DIRECT_RENDER_MIME_TYPES.has(mimeType.toLowerCase())
}

export async function normalizeImageBytes(
  bytes: Uint8Array,
  mimeType: string,
  fileName: string,
  context?: OperationContext,
): Promise<NormalizedImageBytes> {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > MAX_SOURCE_BYTES) {
    throw new RuntimeError("INVALID_INPUT", `Image inputs must contain between 1 byte and ${MAX_SOURCE_BYTES} bytes.`)
  }
  const result = await runImportWorker("image-worker", { bytes, mimeType, fileName }, context)
  const image = result.items.find((item) => item.image)?.image
  if (!image || image.mimeType !== "image/png" || image.width === undefined || image.height === undefined) {
    throw new RuntimeError("INTERNAL", "The image decoder returned no normalized PNG asset.")
  }
  return { bytes: image.bytes, mimeType: image.mimeType, width: image.width, height: image.height }
}

export function isHeicMimeType(mimeType: string): boolean {
  return /^image\/hei[cf](?:-sequence)?$/i.test(mimeType)
}

/** A HEIC/HEIF photo as a JPEG, decoded in the image worker; browsers other than Safari cannot show HEIC. */
export async function convertHeicToJpeg(
  bytes: Uint8Array,
  mimeType: string,
  fileName: string,
  context?: OperationContext,
): Promise<{ bytes: Uint8Array; mimeType: "image/jpeg"; width: number; height: number }> {
  if (!isHeicMimeType(mimeType)) throw new RuntimeError("INVALID_INPUT", "Only HEIC/HEIF images are converted.")
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > MAX_SOURCE_BYTES) {
    throw new RuntimeError("INVALID_INPUT", `Image inputs must contain between 1 byte and ${MAX_SOURCE_BYTES} bytes.`)
  }
  const declared = mimeType.toLowerCase().startsWith("image/heif") ? "image/heif" : "image/heic"
  const result = await runImportWorker("image-worker", { bytes, mimeType: declared, fileName, heicOutput: "jpeg" }, context)
  const image = result.items.find((item) => item.image)?.image
  if (!image || image.mimeType !== "image/jpeg" || image.width === undefined || image.height === undefined) {
    throw new RuntimeError("INTERNAL", "The image decoder returned no JPEG.")
  }
  return { bytes: image.bytes, mimeType: "image/jpeg", width: image.width, height: image.height }
}

export async function normalizeDocumentAssets(
  assets: readonly DocumentAsset[],
  context?: OperationContext,
): Promise<DocumentAsset[]> {
  const normalized: DocumentAsset[] = []
  for (const asset of assets) {
    if (canRenderImageDirectly(asset.mimeType)) {
      normalized.push(asset)
      continue
    }
    const image = await normalizeImageBytes(asset.bytes, asset.mimeType, `asset.${asset.mimeType.split("/")[1] ?? "image"}`, context)
    const sha256 = fileDigest(image.bytes)
    normalized.push({
      ...asset,
      assetId: `${asset.nodeId}:${sha256}`,
      mimeType: image.mimeType,
      sha256,
      bytes: image.bytes,
      width: image.width,
      height: image.height,
    })
  }
  return normalized
}
