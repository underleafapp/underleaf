import { MEDIA_CACHE_BYTES, remoteFileCache, REMOTE_CACHE_TTL_MS, type RemoteCacheEntry } from "./media-cache"
import { getApiCredentials, getApiUrl, resolveUploadUrl } from "@/lib/api-url"

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Compilation aborted", "AbortError")
}

export function waitForMedia<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Compilation aborted", "AbortError"))
    signal.addEventListener("abort", onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort))
    if (signal.aborted) onAbort()
  })
}

/** Resolve an image node's local, data, blob, or remote reference to bytes. */
export async function resolveImageFile(node: Record<string, unknown>, signal?: AbortSignal): Promise<File | null> {
  throwIfAborted(signal)
  if (typeof File !== "undefined" && node.file instanceof File) return node.file
  const url = resolveUploadUrl(typeof node.url === "string" ? node.url : typeof node.imageUrl === "string" ? node.imageUrl : "")
  if (!url) return null
  const isBlob = url.startsWith("blob:")
  if (!isBlob) {
    const cached = remoteFileCache.get(url)
    if (cached && Date.now() - cached.touchedAt < REMOTE_CACHE_TTL_MS) {
      cached.touchedAt = Date.now()
      return waitForMedia(cached.promise, signal)
    }
    if (cached) remoteFileCache.delete(url)
  }
  const load = (async () => {
    if (url.startsWith("data:")) {
      const comma = url.indexOf(",")
      if (comma === -1) return null
      const metadata = url.slice(5, comma)
      const dataPart = url.slice(comma + 1)
      const [declaredMimeType, ...parameters] = metadata.split(";")
      const mimeType = declaredMimeType || "application/octet-stream"
      const isBase64 = parameters.some((parameter) => parameter.toLowerCase() === "base64")
      try {
        const bytes = isBase64
          ? Uint8Array.from(atob(dataPart), (char) => char.charCodeAt(0))
          : new TextEncoder().encode(decodeURIComponent(dataPart))
        const ext = mimeType.split("/")[1]?.split("+")[0] ?? "bin"
        return new File([bytes], `image.${ext}`, { type: mimeType })
      } catch {
        return null
      }
    }
    if (url.startsWith("blob:") || url.startsWith("http://") || url.startsWith("https://") || url.startsWith("/")) {
      try {
        // The shared request intentionally is not tied to one compile's abort
        // signal. A later revision can reuse the bytes already in flight; the
        // caller still checks its signal immediately after awaiting this value.
        const isApiAsset = new URL(url, getApiUrl('/')).origin === new URL(getApiUrl('/')).origin
        const res = await fetch(url, {
          signal: AbortSignal.timeout(30_000),
          ...(isApiAsset ? { credentials: getApiCredentials() } : {}),
        })
        if (!res.ok) return null
        const blob = await res.blob()
        const ext = blob.type.split("/")[1]?.split("+")[0] || "png"
        return new File([blob], `image.${ext}`, { type: blob.type })
      } catch {
        return null
      }
    }
    return null
  })()
  const entry: RemoteCacheEntry | undefined = !isBlob ? { promise: load, touchedAt: Date.now(), bytes: 0 } : undefined
  if (entry) remoteFileCache.set(url, entry)
  const trackedLoad = load.then((file) => {
    if (file && entry) {
      entry.bytes = file.size
      while (remoteFileCache.size > 32 || [...remoteFileCache.values()].reduce((total, item) => total + item.bytes, 0) > MEDIA_CACHE_BYTES) {
        const oldest = remoteFileCache.keys().next().value
        if (oldest === undefined) break
        remoteFileCache.delete(oldest)
      }
    }
    if (!file && remoteFileCache.get(url) === entry) remoteFileCache.delete(url)
    return file
  })
  if (entry) entry.promise = trackedLoad
  return waitForMedia(trackedLoad, signal)
}
