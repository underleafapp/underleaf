import { basename, extname } from "node:path"
import { EXTENSION_TO_LANGUAGE } from "@underleaf/document-export/language-map"
import { RuntimeError } from "../errors"

export type ImportSourceFormat = "pdf" | "docx" | "markdown" | "native" | "html" | "code" | "image" | "text"

export interface ValidatedImportSource {
  format: ImportSourceFormat
  fileName: string
  mimeType: string
  bytes: Uint8Array
}

const MAX_PDF_BYTES = 50 * 1024 * 1024
const MAX_DOCX_BYTES = 25 * 1024 * 1024
const MAX_MARKDOWN_BYTES = 10 * 1024 * 1024
const MAX_NATIVE_BYTES = 50 * 1024 * 1024
const MAX_HTML_BYTES = 10 * 1024 * 1024
const MAX_CODE_BYTES = 1024 * 1024
const MAX_TEXT_BYTES = 10 * 1024 * 1024
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const GENERIC_MIME_TYPES = new Set(["", "application/octet-stream", "binary/octet-stream"])
const IMAGE_MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
  svg: "image/svg+xml", avif: "image/avif", bmp: "image/bmp", tiff: "image/tiff", tif: "image/tiff",
  heic: "image/heic", heif: "image/heif",
}
const SAFE_IMAGE_MIMES = new Set(Object.values(IMAGE_MIME_BY_EXTENSION))

function assertMimeCompatible(mimeType: string, accepted: readonly string[], label: string): void {
  if (!GENERIC_MIME_TYPES.has(mimeType) && !accepted.includes(mimeType)) {
    throw new RuntimeError("INVALID_INPUT", `The ${label} file extension does not match MIME type ${mimeType}.`)
  }
}

/** Enforce format, MIME, filename, and byte limits before parsing untrusted input. */
export function validateImportSource(source: {
  fileName: string
  mimeType: string
  bytes: Uint8Array
}): ValidatedImportSource {
  if (typeof source.fileName !== "string" || typeof source.mimeType !== "string" || source.mimeType.length > 256) {
    throw new RuntimeError("INVALID_INPUT", "The import filename or MIME type is invalid.")
  }
  if (!(source.bytes instanceof Uint8Array) || source.bytes.byteLength === 0) {
    throw new RuntimeError("INVALID_INPUT", "The import source must contain non-empty bytes.")
  }
  if (source.fileName.includes("\0") || source.fileName.length > 4096) {
    throw new RuntimeError("INVALID_INPUT", "The import filename is invalid.")
  }

  const fileName = basename(source.fileName.replaceAll("\\", "/")).trim()
  const extension = extname(fileName).toLowerCase()
  const mimeType = source.mimeType.trim().toLowerCase().split(";", 1)[0]
  if (!fileName || fileName === "." || fileName === "..") {
    throw new RuntimeError("INVALID_INPUT", "The import filename is invalid.")
  }

  if (extension === ".pdf") {
    assertMimeCompatible(mimeType, ["application/pdf", "application/x-pdf"], "PDF")
    if (source.bytes.byteLength > MAX_PDF_BYTES) throw tooLarge("PDF", MAX_PDF_BYTES)
    if (!new TextDecoder().decode(source.bytes.subarray(0, 5)).startsWith("%PDF-")) {
      throw new RuntimeError("INVALID_INPUT", "The source is not a valid PDF file.")
    }
    return { format: "pdf", fileName, mimeType: "application/pdf", bytes: Uint8Array.from(source.bytes) }
  }

  if (extension === ".docx") {
    assertMimeCompatible(mimeType, ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/zip"], "DOCX")
    if (source.bytes.byteLength > MAX_DOCX_BYTES) throw tooLarge("DOCX", MAX_DOCX_BYTES)
    assertZipContainer(source.bytes)
    return {
      format: "docx",
      fileName,
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      bytes: Uint8Array.from(source.bytes),
    }
  }

  if ([".md", ".markdown", ".mdown"].includes(extension)) {
    assertMimeCompatible(mimeType, ["text/markdown", "text/x-markdown", "text/plain"], "Markdown")
    if (source.bytes.byteLength > MAX_MARKDOWN_BYTES) throw tooLarge("Markdown", MAX_MARKDOWN_BYTES)
    return { format: "markdown", fileName, mimeType: "text/markdown", bytes: Uint8Array.from(source.bytes) }
  }

  if (extension === ".underleaf" || fileName.toLowerCase().endsWith(".underleaf.json")) {
    assertMimeCompatible(mimeType, ["application/json", "application/vnd.underleaf.document+json"], "native document")
    if (source.bytes.byteLength > MAX_NATIVE_BYTES) throw tooLarge("native document", MAX_NATIVE_BYTES)
    return { format: "native", fileName, mimeType: "application/vnd.underleaf.document+json", bytes: Uint8Array.from(source.bytes) }
  }

  if ([".html", ".htm"].includes(extension)) {
    assertMimeCompatible(mimeType, ["text/html", "application/xhtml+xml", "text/plain"], "HTML")
    if (source.bytes.byteLength > MAX_HTML_BYTES) throw tooLarge("HTML", MAX_HTML_BYTES)
    return { format: "html", fileName, mimeType: "text/html", bytes: Uint8Array.from(source.bytes) }
  }

  const imageMime = extension ? IMAGE_MIME_BY_EXTENSION[extension.slice(1)] : undefined
  if (imageMime || mimeType.startsWith("image/")) {
    const resolvedMime = imageMime ?? mimeType
    if (!SAFE_IMAGE_MIMES.has(resolvedMime)) throw new RuntimeError("CAPABILITY_UNAVAILABLE", `Images with MIME type ${resolvedMime} are not supported.`)
    if (imageMime && !GENERIC_MIME_TYPES.has(mimeType) && mimeType !== imageMime && !(imageMime === "image/jpeg" && mimeType === "image/jpg")) {
      throw new RuntimeError("INVALID_INPUT", `The image file extension does not match MIME type ${mimeType}.`)
    }
    if (source.bytes.byteLength > MAX_IMAGE_BYTES) throw tooLarge("Image", MAX_IMAGE_BYTES)
    return { format: "image", fileName, mimeType: resolvedMime, bytes: Uint8Array.from(source.bytes) }
  }

  if (extension && Object.hasOwn(EXTENSION_TO_LANGUAGE, extension.slice(1))) {
    if (!GENERIC_MIME_TYPES.has(mimeType) && !mimeType.startsWith("text/") && mimeType !== "application/json") {
      throw new RuntimeError("INVALID_INPUT", `The code file MIME type ${mimeType} is not textual.`)
    }
    if (source.bytes.byteLength > MAX_CODE_BYTES) throw tooLarge("Code", MAX_CODE_BYTES)
    return { format: "code", fileName, mimeType: "text/plain", bytes: Uint8Array.from(source.bytes) }
  }

  if ([".txt", ".typ", ".tex"].includes(extension) || !extension || GENERIC_MIME_TYPES.has(mimeType) || mimeType.startsWith("text/")) {
    if (!GENERIC_MIME_TYPES.has(mimeType) && !mimeType.startsWith("text/") && !["application/x-tex", "application/x-typst"].includes(mimeType)) {
      throw new RuntimeError("INVALID_INPUT", `The text file MIME type ${mimeType} is not textual.`)
    }
    if (source.bytes.byteLength > MAX_TEXT_BYTES) throw tooLarge("Text", MAX_TEXT_BYTES)
    return { format: "text", fileName, mimeType: "text/plain", bytes: Uint8Array.from(source.bytes) }
  }

  throw new RuntimeError("CAPABILITY_UNAVAILABLE", `Import does not recognize ${extension || "this file type"}.`)
}

function tooLarge(label: string, limit: number): RuntimeError {
  return new RuntimeError("INVALID_INPUT", `${label} files must be smaller than ${Math.floor(limit / (1024 * 1024))} MiB.`)
}

const ZIP_END_SIGNATURE = 0x06054b50
const ZIP_CENTRAL_FILE_SIGNATURE = 0x02014b50
const MAX_ZIP_ENTRIES = 10_000
const MAX_EXPANDED_DOCX_BYTES = 128 * 1024 * 1024
const MAX_ZIP_COMMENT = 65_535

/** Reject malformed, ZIP64, and high-expansion DOCX containers before Mammoth decompresses them. */
function assertZipContainer(bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const searchStart = Math.max(0, bytes.byteLength - (22 + MAX_ZIP_COMMENT))
  let endOffset = -1
  for (let offset = bytes.byteLength - 22; offset >= searchStart; offset -= 1) {
    if (view.getUint32(offset, true) === ZIP_END_SIGNATURE) {
      endOffset = offset
      break
    }
  }
  if (endOffset < 0 || endOffset + 22 > bytes.byteLength) {
    throw new RuntimeError("INVALID_INPUT", "The DOCX ZIP directory is missing or damaged.")
  }

  const entries = view.getUint16(endOffset + 10, true)
  const centralDirectoryBytes = view.getUint32(endOffset + 12, true)
  let cursor = view.getUint32(endOffset + 16, true)
  if (entries === 0xffff || centralDirectoryBytes === 0xffff_ffff || cursor === 0xffff_ffff) {
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", "ZIP64 DOCX containers are not supported by this import runtime.")
  }
  if (entries > MAX_ZIP_ENTRIES || cursor + centralDirectoryBytes > endOffset || cursor + centralDirectoryBytes > bytes.byteLength) {
    throw new RuntimeError("INVALID_INPUT", "The DOCX archive directory has invalid bounds.")
  }

  let expandedBytes = 0
  for (let index = 0; index < entries; index += 1) {
    if (cursor + 46 > bytes.byteLength || view.getUint32(cursor, true) !== ZIP_CENTRAL_FILE_SIGNATURE) {
      throw new RuntimeError("INVALID_INPUT", "The DOCX archive contains a malformed entry.")
    }
    const expanded = view.getUint32(cursor + 24, true)
    const nameLength = view.getUint16(cursor + 28, true)
    const extraLength = view.getUint16(cursor + 30, true)
    const commentLength = view.getUint16(cursor + 32, true)
    if (expanded === 0xffff_ffff) {
      throw new RuntimeError("CAPABILITY_UNAVAILABLE", "ZIP64 DOCX entries are not supported by this import runtime.")
    }
    const next = cursor + 46 + nameLength + extraLength + commentLength
    if (next > bytes.byteLength) throw new RuntimeError("INVALID_INPUT", "The DOCX archive contains an out-of-range entry.")
    expandedBytes += expanded
    if (expandedBytes > MAX_EXPANDED_DOCX_BYTES) {
      throw new RuntimeError("INVALID_INPUT", "The expanded DOCX archive exceeds the 128 MiB import limit.")
    }
    cursor = next
  }
  if (cursor !== view.getUint32(endOffset + 16, true) + centralDirectoryBytes) {
    throw new RuntimeError("INVALID_INPUT", "The DOCX archive directory size is inconsistent.")
  }
}
