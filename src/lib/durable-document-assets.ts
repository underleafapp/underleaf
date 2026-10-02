import { detachDocumentData } from "@underleaf/contracts/document-integrity"
import { apiRequest } from "./api-client"

/** Embedded bytes survive offline native use and do not depend on another draft. */
export function blobDataUrl(blob: Blob, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    const abort = () => { signal?.removeEventListener("abort", abort); reader.abort(); reject(new DOMException("Asset conversion aborted", "AbortError")) }
    if (signal?.aborted) { abort(); return }
    signal?.addEventListener("abort", abort, { once: true })
    reader.onload = () => { signal?.removeEventListener("abort", abort); resolve(String(reader.result)) }
    reader.onerror = () => { signal?.removeEventListener("abort", abort); reject(reader.error ?? new Error("Could not read image bytes")) }
    reader.readAsDataURL(blob)
  })
}

/** Finalize temporary import images before making the first durable save. */
export async function embedTransientDocumentAssets<T>(value: T): Promise<T> {
  async function visit(node: unknown): Promise<void> {
    if (!node || typeof node !== "object") return
    const item = node as Record<string, unknown>
    if (item.file instanceof Blob && typeof item.type === "string" && ["img", "file", "audio", "video"].includes(item.type)) {
      item.url = await blobDataUrl(item.file)
      delete item.file
      delete item.preview
    }
    if (Array.isArray(item.children)) for (const child of item.children) await visit(child)
  }
  if (Array.isArray(value)) for (const node of value) await visit(node)
  return value
}

export async function embedOwnedDocumentAssets<T>(value: T): Promise<T> {
  const detached = detachDocumentData(value)
  const assets = new Map<string, string>()
  async function visit(node: unknown): Promise<void> {
    if (!node || typeof node !== "object") return
    const item = node as Record<string, unknown>
    if (typeof item.url === "string" && /^(?:https?:\/\/[^/]+)?\/api\/uploads\/[\w-]+(?:\?.*)?$/.test(item.url)) {
      const url = item.url
      let embedded = assets.get(url)
      if (!embedded) {
        const bytes = await apiRequest<Blob>(url, { responseType: "blob", timeoutMs: 10_000 })
        embedded = await blobDataUrl(bytes)
        assets.set(url, embedded)
      }
      item.url = embedded
    }
    if (Array.isArray(item.children)) for (const child of item.children) await visit(child)
  }
  if (Array.isArray(detached)) for (const node of detached) await visit(node)
  return detached
}
