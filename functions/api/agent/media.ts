import type { AgentMessage, AgentMessagePart } from "./model-types"

const UPLOAD_URL_RE = /\/api\/uploads\/([0-9a-f-]{36})(?:[/?#]|$)/i
// A 20 MB upload can expand to about 27 MB as base64 and leave no room for
// surrounding request data. Keep the provider cap conservative.
export const MAX_PROVIDER_ATTACHMENT_BYTES = 8 * 1024 * 1024

const SUPPORTED_ATTACHMENT_TYPES = new Set([
  "image/jpeg", "image/png", "image/gif", "image/webp", "image/avif",
  "image/bmp", "image/tiff", "application/pdf",
])

function normalizeContentType(raw: string | undefined): string {
  return (raw ?? "").split(";", 1)[0].trim().toLowerCase()
}

export function isSupportedAttachmentContentType(contentType: string | undefined): boolean {
  return SUPPORTED_ATTACHMENT_TYPES.has(normalizeContentType(contentType))
}

function hasPrefix(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.every((value, index) => bytes[index] === value)
}

/** Detect unambiguous media signatures; R2 metadata is not trusted. */
export function sniffAttachmentContentType(bytes: Uint8Array): string | null {
  if (hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png"
  if (hasPrefix(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg"
  if (hasPrefix(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || hasPrefix(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])) return "image/gif"
  if (hasPrefix(bytes, [0x52, 0x49, 0x46, 0x46]) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp"
  if (hasPrefix(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"
  if (hasPrefix(bytes, [0x42, 0x4d])) return "image/bmp"
  if (hasPrefix(bytes, [0x49, 0x49, 0x2a, 0x00]) || hasPrefix(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return "image/tiff"
  // AVIF is an ISO BMFF file with an avif/avis major brand at bytes 8-11.
  if ((bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70)
      && ((bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x66)
        || (bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x73))) return "image/avif"
  return null
}

export function validateAttachmentSignature(bytes: Uint8Array, declaredContentType: string): boolean {
  const declared = normalizeContentType(declaredContentType)
  const actual = sniffAttachmentContentType(bytes)
  return actual !== null && actual === declared
}

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64")
  }
  let binary = ""
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length))
    for (let i = 0; i < chunk.length; i++) {
      binary += String.fromCharCode(chunk[i])
    }
  }
  return btoa(binary)
}

/** Hydrate only the current provider request; persisted sessions retain refs. */
export async function hydrateImageReferences(
  db: D1Database,
  bucket: R2Bucket | undefined,
  userId: string,
  messages: readonly AgentMessage[],
  cache?: Map<string, { data: string; contentType: string }>,
  signal?: AbortSignal,
): Promise<AgentMessage[]> {
  if (!bucket) return [...messages]
  const keys = new Set<string>()
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue
    for (const part of message.content) {
      if (!part || typeof part !== "object" || Array.isArray(part)) continue
      const candidate = part as AgentMessagePart
      if ((candidate.type !== "image_ref" && candidate.type !== "file_ref") || typeof candidate.url !== "string") continue
      const match = candidate.url.match(UPLOAD_URL_RE)
      if (match?.[1]) keys.add(match[1])
    }
  }
  if (keys.size === 0) return [...messages]

  const resolved = cache ?? new Map<string, { data: string; contentType: string }>()
  for (const key of keys) {
    if (signal?.aborted) {
      const error = new Error("AGENT_ABORTED")
      error.name = "AbortError"
      throw error
    }
    if (resolved.has(key)) continue
    const row = await db.prepare("SELECT r2_key FROM uploads WHERE id = ? AND user_id = ?").bind(key, userId).first<{ r2_key: string }>()
    if (!row) continue
    const object = await bucket.get(row.r2_key)
    if (!object || (object.size ?? 0) > MAX_PROVIDER_ATTACHMENT_BYTES) continue
    const contentType = normalizeContentType(object.httpMetadata?.contentType)
    if (!isSupportedAttachmentContentType(contentType)) continue
    const bytes = new Uint8Array(await object.arrayBuffer())
    if (signal?.aborted) {
      const error = new Error("AGENT_ABORTED")
      error.name = "AbortError"
      throw error
    }
    if (bytes.byteLength > MAX_PROVIDER_ATTACHMENT_BYTES) continue
    const actualContentType = sniffAttachmentContentType(bytes)
    if (!actualContentType || actualContentType !== contentType) continue
    resolved.set(key, { contentType: actualContentType, data: "data:" + actualContentType + ";base64," + toBase64(bytes) })
  }

  if (resolved.size === 0) return [...messages]
  return messages.map((message) => {
    if (!Array.isArray(message.content)) return message
    return {
      ...message,
      content: message.content.map((part) => {
        if (!part || typeof part !== "object" || Array.isArray(part)) return part
        const candidate = part as AgentMessagePart
        if ((candidate.type !== "image_ref" && candidate.type !== "file_ref") || typeof candidate.url !== "string") return part
        const key = candidate.url.match(UPLOAD_URL_RE)?.[1]
        const image = key ? resolved.get(key) : undefined
        return image ? { ...candidate, type: candidate.type === "file_ref" ? "file_data" : "image_data", data: image.data, contentType: image.contentType } : part
      }),
    }
  })
}
