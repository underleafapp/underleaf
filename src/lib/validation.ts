import { PUBLISHING_SCHEMA, UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@/contracts/document/schema"

/** The only supported interchange format is the V2 document itself. */
export const UNDERLEAF_FORMAT = "underleaf" as const
export const CURRENT_FORMAT_VERSION = 2
export const MIN_SUPPORTED_VERSION = 2
export const MAX_SUPPORTED_VERSION = 2
export const UnderleafFileSchema = UNDERLEAF_DOCUMENT_SCHEMA
export type UnderleafFileData = UnderleafDocument

export function validateUnderleafFile(raw: unknown):
  | { valid: true; data: UnderleafFileData }
  | { valid: false; error: string } {
  const result = UnderleafFileSchema.safeParse(raw)
  if (result.success) return { valid: true, data: result.data }
  return { valid: false, error: "Unsupported legacy format. Only V2 Plate documents can be imported." }
}

export function validatePublishingSettings(value: unknown): Record<string, string> {
  const result = PUBLISHING_SCHEMA.safeParse(value)
  if (result.success) return {}
  return Object.fromEntries(result.error.issues.map((issue) => [issue.path.join(".") || "publishing", issue.message]))
}

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp", "svg", "avif", "bmp", "tiff", "tif", "heic", "heif"])
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "image/avif",
  "image/bmp",
  "image/tiff",
  "image/heic",
  "image/heif",
])

function isImageByExtension(file: File): boolean {
  const extension = file.name.split(".").pop()?.toLowerCase()
  return extension ? IMAGE_EXTENSIONS.has(extension) : false
}

export function isImageFile(file: File): boolean {
  return ALLOWED_IMAGE_TYPES.has(file.type) || isImageByExtension(file)
}

export function validateImageFile(file: File): string | null {
  if (file.size > 20 * 1024 * 1024) return "Image must be smaller than 20MB"
  if (!isImageFile(file)) return "Unsupported image type. Use JPEG, PNG, GIF, SVG, or HEIC"
  return null
}
