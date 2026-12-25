import type imageCompression from "browser-image-compression"
export interface CompressOptions {
  maxWidth?: number
  quality?: number
  format?: "image/jpeg" | "image/webp" | "image/png"
  /** Return the compressed output even when it is larger than the input. */
  keepWhenLarger?: boolean
  /** Throw on decode/compression failure instead of returning the original file. */
  strict?: boolean
}

export async function compressImage(file: File, opts: CompressOptions): Promise<File> {
  if (file.type === "image/svg+xml" || file.type === "image/gif") return file

  // No web worker: the library's worker loads its own script from cdn.jsdelivr.net, a network call in a
  // local app that also fails offline. Compressing on the page is quick enough for the sizes pasted.
  const options: Parameters<typeof imageCompression>[1] = { useWebWorker: false }
  if (opts.maxWidth) options.maxWidthOrHeight = opts.maxWidth
  if (opts.quality != null) options.initialQuality = opts.quality
  if (opts.format) options.fileType = opts.format

  try {
    const { default: compress } = await import('browser-image-compression')
    const compressed = await compress(file, options)
    if (!opts.keepWhenLarger && compressed.size >= file.size) return file
    return compressed
  } catch (err) {
    if (opts.strict) throw err
    return file
  }
}

const HEIC_MIME_RE = /^image\/heic/i
const HEIF_MIME_RE = /^image\/heif/i
const HEIC_EXT_RE = /\.(heic|heif)$/i

export const HEIC_UNSUPPORTED_MESSAGE =
  "This HEIC/HEIF image can't be opened in your browser. Please convert it to JPEG or PNG and try again."

export function isHeicFile(file: File): boolean {
  return HEIC_MIME_RE.test(file.type) || HEIF_MIME_RE.test(file.type) || HEIC_EXT_RE.test(file.name)
}

const UNSUPPORTED_CROP_TYPES = ["image/svg+xml", "image/gif"]
const UNSUPPORTED_CROP_EXT_RE = /\.(svg|gif)(?:[?#]|$)/i

function isUnsupportedCropType(type: string): boolean {
  const t = type.toLowerCase()
  return UNSUPPORTED_CROP_TYPES.includes(t)
}

export function isCropSupported(type: string | File | undefined, url: string | undefined): boolean {
  const mimeType = typeof type === "string" ? type : type && typeof type === "object" && "type" in type ? (type as File).type : undefined
  if (mimeType != null && mimeType !== "") {
    return !isUnsupportedCropType(mimeType)
  }
  if (!url) return false
  const path = url.split(/[?#]/)[0]
  if (path.startsWith("data:")) {
    const mime = path.slice(5).split(/[;,]/)[0]
    return mime ? !isUnsupportedCropType(mime) : true
  }
  return !UNSUPPORTED_CROP_EXT_RE.test(path)
}
