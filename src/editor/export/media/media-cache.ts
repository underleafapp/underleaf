const REMOTE_CACHE_TTL_MS = 10 * 60 * 1000
const MEDIA_CACHE_LIMIT = 64
const MEDIA_CACHE_BYTES = 32 * 1024 * 1024

export interface RemoteCacheEntry {
  promise: Promise<File | null>
  touchedAt: number
  bytes: number
}

export const remoteFileCache = new Map<string, RemoteCacheEntry>()
const processedMediaCache = new Map<string, { file: File; ext: string }>()
let processedMediaBytes = 0
const fileHashCache = new WeakMap<File, Promise<string>>()

export async function sha256(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value)
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

export function mediaId(prefix: string, nodeKey: string, fingerprint: string): string {
  return `${prefix}_${nodeKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48)}_${fingerprint}`
}

export function rememberMedia(key: string, value: { file: File; ext: string }): void {
  const previous = processedMediaCache.get(key)
  if (previous) processedMediaBytes -= previous.file.size
  processedMediaCache.delete(key)
  processedMediaCache.set(key, value)
  processedMediaBytes += value.file.size
  while (processedMediaCache.size > MEDIA_CACHE_LIMIT || processedMediaBytes > MEDIA_CACHE_BYTES) {
    const oldest = processedMediaCache.keys().next().value as string
    const removed = processedMediaCache.get(oldest)
    processedMediaCache.delete(oldest)
    processedMediaBytes -= removed?.file.size ?? 0
  }
}

export function getProcessedMedia(key: string): { file: File; ext: string } | undefined {
  const value = processedMediaCache.get(key)
  if (!value) return undefined
  // Promote hits so the bounded cache behaves as an LRU, not FIFO.
  processedMediaCache.delete(key)
  processedMediaCache.set(key, value)
  return value
}

export function resetProcessedMediaCache(): void {
  remoteFileCache.clear()
  processedMediaCache.clear()
  processedMediaBytes = 0
}

export async function fingerprintFile(file: File): Promise<string> {
  const cached = fileHashCache.get(file)
  if (cached) return cached
  const hash = file.arrayBuffer().then((bytes) => sha256(new Uint8Array(bytes)))
  fileHashCache.set(file, hash)
  return hash
}

export { MEDIA_CACHE_BYTES, REMOTE_CACHE_TTL_MS }
