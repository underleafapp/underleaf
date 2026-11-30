/// <reference path="./sharp.d.ts" />
/// <reference path="./heic-decode.d.ts" />
import { createCanvas, ImageData, loadImage, type Canvas } from "@napi-rs/canvas"
import sharp from "sharp"
import { RuntimeError } from "../errors"

const MAX_INPUT_PIXELS = 40_000_000
const MAX_OUTPUT_PIXELS = 20_000_000
const MAX_OUTPUT_SIDE = 8_000
const SAFE_SVG_BYTES = 10 * 1024 * 1024

interface HeicDecodeResult {
  width: number
  height: number
  data: Uint8ClampedArray
}

type HeicDecoder = (input: { buffer: Buffer }) => Promise<HeicDecodeResult>

let heicDecoder: Promise<HeicDecoder> | undefined
/** Loaded on first HEIC input; a literal import lets the standalone build embed it. */
async function decodeHeic(input: { buffer: Buffer }): Promise<HeicDecodeResult> {
  heicDecoder ??= import("heic-decode").then(module => module.default as HeicDecoder)
  return (await heicDecoder)(input)
}

export interface NormalizedImportImage {
  bytes: Uint8Array
  mimeType: "image/png" | "image/jpeg"
  width: number
  height: number
  sourceWidth: number
  sourceHeight: number
}

function dimensions(width: number, height: number): { width: number; height: number } {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new RuntimeError("INVALID_INPUT", "The image has invalid dimensions.")
  }
  if (width * height > MAX_INPUT_PIXELS) {
    throw new RuntimeError("INVALID_INPUT", "Images larger than 40 megapixels cannot be imported safely.")
  }
  const scale = Math.min(
    1,
    MAX_OUTPUT_SIDE / width,
    MAX_OUTPUT_SIDE / height,
    Math.sqrt(MAX_OUTPUT_PIXELS / (width * height)),
  )
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  }
}

function heifDimensions(bytes: Uint8Array): readonly { width: number; height: number }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let brands: string[] = []
  const found: Array<{ width: number; height: number }> = []
  let boxesVisited = 0

  const fourcc = (offset: number): string => String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  )

  const visit = (start: number, end: number, depth: number): void => {
    if (depth > 8) throw new RuntimeError("INVALID_INPUT", "The HEIF container nesting is too deep.")
    let offset = start
    while (offset < end) {
      if (++boxesVisited > 10_000 || offset + 8 > end) {
        throw new RuntimeError("INVALID_INPUT", "The HEIF container has an invalid box table.")
      }
      const size32 = view.getUint32(offset, false)
      const type = fourcc(offset + 4)
      let headerSize = 8
      let size = size32
      if (size32 === 1) {
        if (offset + 16 > end) throw new RuntimeError("INVALID_INPUT", "The HEIF container has a truncated extended box.")
        const extendedSize = view.getBigUint64(offset + 8, false)
        if (extendedSize > BigInt(Number.MAX_SAFE_INTEGER)) throw new RuntimeError("INVALID_INPUT", "The HEIF container box is too large.")
        size = Number(extendedSize)
        headerSize = 16
      } else if (size32 === 0) {
        size = end - offset
      }
      if (size < headerSize || offset + size > end) {
        throw new RuntimeError("INVALID_INPUT", "The HEIF container has an out-of-bounds box.")
      }
      const payload = offset + headerSize
      const boxEnd = offset + size

      if (type === "ftyp") {
        if (boxEnd - payload < 8 || (boxEnd - payload - 8) % 4 !== 0) {
          throw new RuntimeError("INVALID_INPUT", "The HEIF file type box is malformed.")
        }
        brands = [fourcc(payload), ...Array.from(
          { length: (boxEnd - payload - 8) / 4 },
          (_, index) => fourcc(payload + 8 + index * 4),
        )]
      } else if (type === "ispe" && boxEnd - payload >= 12) {
        const width = view.getUint32(payload + 4, false)
        const height = view.getUint32(payload + 8, false)
        if (width > 0 && height > 0) found.push({ width, height })
      }

      if (type === "meta" || type === "iprp" || type === "ipco") {
        const childrenStart = payload + (type === "meta" ? 4 : 0)
        if (childrenStart > boxEnd) throw new RuntimeError("INVALID_INPUT", "The HEIF metadata box is truncated.")
        visit(childrenStart, boxEnd, depth + 1)
      }
      offset = boxEnd
    }
  }

  visit(0, bytes.byteLength, 0)
  const validBrands = new Set(["mif1", "msf1", "heic", "heix", "hevc", "hevx"])
  if (!brands.some((brand) => validBrands.has(brand)) || found.length === 0) {
    throw new RuntimeError("INVALID_INPUT", "The source is not a supported HEIC/HEIF image.")
  }
  for (const image of found) dimensions(image.width, image.height)
  return found
}

function validateSvg(bytes: Uint8Array): void {
  if (bytes.byteLength > SAFE_SVG_BYTES) throw new RuntimeError("INVALID_INPUT", "SVG images must be smaller than 10 MiB.")
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  if (/<!DOCTYPE|<!ENTITY|<\s*script\b|<\s*foreignObject\b|\son[a-z]+\s*=|@import/i.test(source)) {
    throw new RuntimeError("INVALID_INPUT", "SVG images with scripts, external references, or active content cannot be imported.")
  }
  for (const match of source.matchAll(/\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const value = match[1] ?? match[2] ?? match[3] ?? ""
    if (!value.startsWith("#")) {
      throw new RuntimeError("INVALID_INPUT", "SVG images with external or embedded resource references cannot be imported.")
    }
  }
  for (const match of source.matchAll(/url\(\s*(["']?)([^)"']+)\1\s*\)/gi)) {
    if (!match[2]?.trim().startsWith("#")) {
      throw new RuntimeError("INVALID_INPUT", "SVG images with external resource references cannot be imported.")
    }
  }
}

function assertBmpHeader(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.byteLength < 26 || String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0) !== "BM") {
    throw new RuntimeError("INVALID_INPUT", "The source is not a valid BMP image.")
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const headerSize = view.getUint32(14, true)
  let width: number
  let height: number
  let planes: number
  let bitsPerPixel: number
  let compression = 0
  if (headerSize === 12) {
    if (bytes.byteLength < 26) throw new RuntimeError("INVALID_INPUT", "The BMP header is truncated.")
    width = view.getUint16(18, true)
    height = view.getUint16(20, true)
    planes = view.getUint16(22, true)
    bitsPerPixel = view.getUint16(24, true)
  } else if (headerSize >= 40 && 14 + headerSize <= bytes.byteLength) {
    width = view.getInt32(18, true)
    height = Math.abs(view.getInt32(22, true))
    planes = view.getUint16(26, true)
    bitsPerPixel = view.getUint16(28, true)
    compression = view.getUint32(30, true)
  } else {
    throw new RuntimeError("INVALID_INPUT", "The BMP header format is not supported.")
  }
  if (planes !== 1 || ![1, 4, 8, 16, 24, 32].includes(bitsPerPixel) || ![0, 3].includes(compression)) {
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", "This BMP compression format is not supported.")
  }
  dimensions(width, height)
  return { width, height }
}

async function normalizeBmp(bytes: Uint8Array): Promise<NormalizedImportImage> {
  const source = assertBmpHeader(bytes)
  const image = await loadImage(Buffer.from(bytes))
  if (image.width !== source.width || image.height !== source.height) {
    throw new RuntimeError("INVALID_INPUT", "The BMP pixel dimensions do not match its header.")
  }
  const output = dimensions(image.width, image.height)
  const canvas = createCanvas(output.width, output.height)
  canvas.getContext("2d").drawImage(image, 0, 0, output.width, output.height)
  const png = Uint8Array.from(canvas.toBuffer("image/png"))
  canvas.width = 0
  canvas.height = 0
  return {
    bytes: png,
    mimeType: "image/png",
    width: output.width,
    height: output.height,
    sourceWidth: image.width,
    sourceHeight: image.height,
  }
}

export interface NormalizeImageOptions {
  /** HEIC/HEIF are photos, so they can come out as JPEG; every other format stays PNG. */
  heicOutput?: "png" | "jpeg"
}

function encodeHeifCanvas(canvas: Canvas, output: "png" | "jpeg"): Uint8Array {
  return Uint8Array.from(output === "jpeg" ? canvas.toBuffer("image/jpeg", 88) : canvas.toBuffer("image/png"))
}

async function normalizeHeif(bytes: Uint8Array, encoding: "png" | "jpeg"): Promise<NormalizedImportImage> {
  const validDimensions = heifDimensions(bytes)
  const decoded = await decodeHeic({ buffer: Buffer.from(bytes) })
  if (!validDimensions.some(({ width, height }) => decoded.width <= width && decoded.height <= height)) {
    throw new RuntimeError("INVALID_INPUT", "The HEIF pixel dimensions do not match its container metadata.")
  }
  const output = dimensions(decoded.width, decoded.height)
  if (decoded.data.byteLength !== decoded.width * decoded.height * 4) {
    throw new RuntimeError("INVALID_INPUT", "The HEIF decoder returned invalid pixel data.")
  }
  const canvas = createCanvas(decoded.width, decoded.height)
  const source = new ImageData(decoded.data, decoded.width, decoded.height)
  canvas.getContext("2d").putImageData(source, 0, 0)
  let bytesOut: Uint8Array
  if (output.width === decoded.width && output.height === decoded.height) {
    bytesOut = encodeHeifCanvas(canvas, encoding)
  } else {
    const resized = createCanvas(output.width, output.height)
    resized.getContext("2d").drawImage(canvas, 0, 0, output.width, output.height)
    bytesOut = encodeHeifCanvas(resized, encoding)
    resized.width = 0
    resized.height = 0
  }
  canvas.width = 0
  canvas.height = 0
  return {
    bytes: bytesOut,
    mimeType: encoding === "jpeg" ? "image/jpeg" : "image/png",
    width: output.width,
    height: output.height,
    sourceWidth: decoded.width,
    sourceHeight: decoded.height,
  }
}

function expectedSharpFormats(mimeType: string): readonly string[] | undefined {
  switch (mimeType) {
    case "image/png": return ["png"]
    case "image/jpeg":
    case "image/jpg": return ["jpeg"]
    case "image/gif": return ["gif"]
    case "image/webp": return ["webp"]
    case "image/svg+xml": return ["svg"]
    case "image/avif": return ["heif"]
    case "image/tiff": return ["tiff"]
    default: return undefined
  }
}

async function normalizeWithSharp(bytes: Uint8Array, mimeType: string): Promise<NormalizedImportImage> {
  if (mimeType === "image/svg+xml") validateSvg(bytes)
  const input = Buffer.from(bytes)
  const source = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error", sequentialRead: true })
  const metadata = await source.metadata()
  const formats = expectedSharpFormats(mimeType)
  if (!formats?.includes(metadata.format ?? "")) {
    throw new RuntimeError("INVALID_INPUT", `The image bytes do not match the declared ${mimeType} type.`)
  }
  if (mimeType === "image/avif" && metadata.compression !== "av1") {
    throw new RuntimeError("INVALID_INPUT", "The image bytes are not an AVIF image.")
  }
  const width = metadata.autoOrient?.width ?? metadata.width
  const height = metadata.autoOrient?.height ?? metadata.height
  if (!width || !height) throw new RuntimeError("INVALID_INPUT", "The image does not declare usable dimensions.")
  const output = dimensions(width, height)
  const pipeline = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error", sequentialRead: true }).rotate()
  if (output.width !== width || output.height !== height) {
    pipeline.resize({ width: output.width, height: output.height, fit: "fill" })
  }
  const converted = await pipeline.png().toBuffer({ resolveWithObject: true })
  if (converted.info.width !== output.width || converted.info.height !== output.height) {
    throw new RuntimeError("RENDER_FAILED", "The image decoder returned unexpected dimensions.")
  }
  return {
    bytes: Uint8Array.from(converted.data),
    mimeType: "image/png",
    width: converted.info.width,
    height: converted.info.height,
    sourceWidth: width,
    sourceHeight: height,
  }
}

/** Decode and normalize user images in a killable worker before storing their bytes. */
export async function normalizeImportImage(bytes: Uint8Array, mimeType: string, options: NormalizeImageOptions = {}): Promise<NormalizedImportImage> {
  try {
    if (mimeType === "image/bmp") return await normalizeBmp(bytes)
    if (mimeType === "image/heic" || mimeType === "image/heif") return await normalizeHeif(bytes, options.heicOutput ?? "png")
    if (expectedSharpFormats(mimeType)) return await normalizeWithSharp(bytes, mimeType)
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", `Images with MIME type ${mimeType} are not supported.`)
  } catch (error) {
    if (error instanceof RuntimeError) throw error
    const detail = error instanceof Error ? ` ${error.message}` : ""
    throw new RuntimeError("INVALID_INPUT", `The ${mimeType} image could not be decoded.${detail}`, { cause: error })
  }
}
