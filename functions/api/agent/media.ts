import type { SessionMessagePart } from "./types"

const UPLOAD_URL_RE = /\/api\/uploads\/([0-9a-f-]{36})(?:[/?#]|$)/i
const MAX_PROVIDER_IMAGE_BYTES = 8 * 1024 * 1024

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
  messages: any[],
  cache?: Map<string, { data: string; contentType: string }>,
): Promise<any[]> {
  if (!bucket) return messages
  const keys = new Set<string>()
  for (const message of messages) {
    if (!Array.isArray(message?.content)) continue
    for (const part of message.content as SessionMessagePart[]) {
      if (part?.type !== "image_ref" || typeof part.url !== "string") continue
      const match = part.url.match(UPLOAD_URL_RE)
      if (match?.[1]) keys.add(match[1])
    }
  }
  if (keys.size === 0) return messages

  const resolved = cache ?? new Map<string, { data: string; contentType: string }>()
  for (const key of keys) {
    if (resolved.has(key)) continue
    const row = await db.prepare("SELECT r2_key FROM uploads WHERE id = ? AND user_id = ?").bind(key, userId).first<{ r2_key: string }>()
    if (!row) continue
    const object = await bucket.get(row.r2_key)
    if (!object || (object.size ?? 0) > MAX_PROVIDER_IMAGE_BYTES) continue
    const contentType = object.httpMetadata?.contentType ?? "image/jpeg"
    const bytes = new Uint8Array(await object.arrayBuffer())
    if (bytes.byteLength > MAX_PROVIDER_IMAGE_BYTES) continue
    resolved.set(key, { contentType, data: `data:${contentType};base64,${toBase64(bytes)}` })
  }

  if (resolved.size === 0) return messages
  return messages.map((message) => {
    if (!Array.isArray(message?.content)) return message
    return {
      ...message,
      content: message.content.map((part: SessionMessagePart) => {
        if (part?.type !== "image_ref" || typeof part.url !== "string") return part
        const key = part.url.match(UPLOAD_URL_RE)?.[1]
        const image = key ? resolved.get(key) : undefined
        return image ? { ...part, type: "image_data", data: image.data, contentType: image.contentType } : part
      }),
    }
  })
}
