import { validateAttachmentSignature } from "../agent/media"

export const UPLOAD_TYPES = ["draft-image", "chat-image", "chat-attachment"] as const
export type UploadType = (typeof UPLOAD_TYPES)[number]
export const MAX_FILE_SIZE = 20 * 1024 * 1024
export const CLIENT_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^[a-zA-Z0-9_-]{21}$/i

const SAFE_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/tiff",
])

export interface UploadPolicyFailure {
  status: 400 | 413 | 415
  message: string
}

export function isValidUploadType(value: string | null): value is UploadType {
  return UPLOAD_TYPES.includes(value as UploadType)
}

export function normalizeContentType(raw: string | undefined): string {
  return (raw ?? "").split(";", 1)[0].trim().toLowerCase()
}

export function validateUploadType(value: string): UploadPolicyFailure | null {
  return isValidUploadType(value)
    ? null
    : { status: 400, message: `Invalid upload type. Must be one of: ${UPLOAD_TYPES.join(", ")}` }
}

export function validateDeclaredContentType(uploadType: UploadType, contentType: string): UploadPolicyFailure | null {
  if (contentType.startsWith("image/heic") || contentType.startsWith("image/heif")) {
    return { status: 415, message: "HEIC/HEIF images are not supported. Please convert to JPEG or PNG before uploading." }
  }
  if (!SAFE_IMAGE_TYPES.has(contentType) && !(uploadType === "chat-attachment" && contentType === "application/pdf")) {
    return { status: 415, message: "Only supported images and PDF attachments are accepted" }
  }
  return null
}

export function uploadMaxBytes(uploadType: UploadType): number {
  return uploadType === "chat-attachment" || uploadType === "chat-image" ? 8 * 1024 * 1024 : MAX_FILE_SIZE
}

export function validateUploadSize(uploadType: UploadType, contentLength: string | null, actualSize: number): UploadPolicyFailure | null {
  const maxBytes = uploadMaxBytes(uploadType)
  const maxMb = maxBytes / (1024 * 1024)
  if (contentLength && parseInt(contentLength, 10) > maxBytes) {
    return { status: 413, message: `File too large (max ${maxMb}MB)` }
  }
  if (actualSize > maxBytes) {
    return { status: 413, message: `File too large (max ${maxMb}MB)` }
  }
  return null
}

export function validateUploadSignature(bytes: Uint8Array, contentType: string): UploadPolicyFailure | null {
  return validateAttachmentSignature(bytes, contentType)
    ? null
    : { status: 415, message: "The file contents do not match the declared media type" }
}

// Filenames are stored in R2 contentDisposition and echoed by the read path.
export function sanitizeFilename(raw: string | null): string {
  const cleaned = (raw ?? "")
    .replace(/[\x00-\x1f\x7f"]/g, "")
    .trim()
    .slice(0, 100)
  return cleaned || "image"
}

export function buildUploadMetadata(contentType: string, filename: string): R2HTTPMetadata {
  return {
    contentType,
    contentDisposition: `inline; filename="${filename}"`,
  }
}

export function safeReadContentType(raw: string | undefined): string {
  const normalized = normalizeContentType(raw)
  return SAFE_IMAGE_TYPES.has(normalized) ? normalized : "application/octet-stream"
}

export interface UploadRow {
  id: string
  user_id: string
  r2_key: string
}

export interface UploadTargetInput {
  ownerId: string
  uploadType: UploadType
  draftId: string
  clientKey: string
}

export interface UploadTarget {
  existing: UploadRow | null
  serverKey: string
  storageKey: string
}

export async function findUploadTarget(db: D1Database, input: UploadTargetInput): Promise<UploadRow | null> {
  return db.prepare(
    "SELECT id, r2_key FROM uploads WHERE user_id = ? AND type = ? AND (draft_id = ? OR (draft_id IS NULL AND ? IS NULL)) AND client_key = ?",
  ).bind(input.ownerId, input.uploadType, input.draftId || null, input.draftId || null, input.clientKey).first<UploadRow>()
}

export function createUploadTarget(input: UploadTargetInput, existing: UploadRow | null): UploadTarget {
  const serverKey = existing?.id ?? crypto.randomUUID()
  return {
    existing,
    serverKey,
    storageKey: existing?.r2_key ?? (input.uploadType === "chat-image" || input.uploadType === "chat-attachment"
      ? `chat-images/${input.ownerId}/${serverKey}`
      : `drafts/${input.ownerId}/${input.draftId}/images/${serverKey}`),
  }
}

export async function findOwnedDraft(db: D1Database, draftId: string, ownerId: string): Promise<boolean> {
  const draft = await db.prepare("SELECT id FROM drafts WHERE id = ? AND user_id = ?")
    .bind(draftId, ownerId).first<{ id: string }>()
  return Boolean(draft)
}

export async function insertUploadRecord(
  db: D1Database,
  input: UploadTargetInput,
  target: UploadTarget,
  now = Date.now(),
): Promise<D1Result> {
  return db.prepare(
    "INSERT OR IGNORE INTO uploads (id, user_id, draft_id, type, client_key, r2_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).bind(
    target.serverKey,
    input.ownerId,
    input.uploadType === "draft-image" ? input.draftId : null,
    input.uploadType,
    input.clientKey,
    target.storageKey,
    now,
  ).run()
}
