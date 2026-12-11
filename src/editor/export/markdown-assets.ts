import { assetService } from "@/lib/asset-service"
import { firstNodeString, isNodeRecord, nodeId, nodeType } from "@/editor/document/node-utils"

export interface MarkdownImportOptions {
  /** Set false when the caller must persist the draft before uploading assets. */
  materialize?: boolean
}

export class MarkdownAssetError extends Error {
  constructor(public readonly failures: string[]) {
    super(`Could not import ${failures.length} Markdown image${failures.length === 1 ? "" : "s"}.`)
    this.name = "MarkdownAssetError"
  }
}

function isAbortError(error: unknown): boolean {
  return isNodeRecord(error) && error.name === "AbortError"
}

function isImportableImageUrl(url: string): boolean {
  return url.startsWith("/") || /^https?:\/\//i.test(url)
}

/**
 * Resolve Markdown image URLs into durable draft uploads before saving an
 * imported document. Embedded data URLs remain embedded; remote and app-local
 * URLs are fetched once and stored under the new draft so later PDF exports do
 * not depend on the original Markdown host or its CORS policy.
 */
export async function materializeMarkdownImages(
  value: import("platejs").Value,
  draftId: string,
  signal?: AbortSignal,
): Promise<import("platejs").Value> {
  const failures: string[] = []
  const imageNodes: Array<{ node: Record<string, unknown>; index: number }> = []
  const visit = (node: unknown) => {
    if (!isNodeRecord(node)) return
    if (nodeType(node) === "img") imageNodes.push({ node, index: imageNodes.length })
    if (Array.isArray(node.children)) node.children.forEach(visit)
  }
  value.forEach(visit)

  let next = 0
  const worker = async () => {
    while (next < imageNodes.length) {
      const { node, index } = imageNodes[next++]
      if (signal?.aborted) throw new DOMException("Markdown import aborted", "AbortError")
      const url = firstNodeString(node, ["url", "imageUrl"]) ?? ""
      if (!url || url.startsWith("data:")) continue
      if (!isImportableImageUrl(url)) {
        failures.push(`Image ${index + 1} uses a relative path (${url}); choose an embedded data URL or an absolute image URL.`)
        continue
      }
      try {
        const response = await fetch(url, { signal })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const blob = await response.blob()
        if (!blob.type.startsWith("image/")) throw new Error("the response was not an image")
        const filename = url.split("/").pop()?.split("?")[0] || `markdown-image-${index + 1}.png`
        const file = new File([blob], filename, { type: blob.type })
        const existingId = nodeId(node)
        const uploadKey = existingId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existingId)
          ? existingId
          : crypto.randomUUID()
        node.id = uploadKey
        const result = await assetService.upload(uploadKey, file, {
          type: "draft-image",
          draftId,
          compress: true,
          signal,
        })
        node.url = result.url
        delete node.imageUrl
        delete node.file
      } catch (error) {
        if (isAbortError(error)) throw error
        failures.push(`Image ${index + 1} (${url}) could not be fetched or stored: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(3, imageNodes.length) }, worker))
  if (failures.length > 0) throw new MarkdownAssetError(failures)
  return value
}
