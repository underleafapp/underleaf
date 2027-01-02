import type { Value } from "platejs"
import { isNodeRecord } from "@/editor/document/node-utils"
import { readDocumentImage } from "@/lib/asset-service"
import { safeMediaUrl } from "@/lib/media-policy"

function blobDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** Relative images are served beside the editor. Embed them before exporting away from that URL. */
export async function embedExportImages(value: Value): Promise<Value> {
  const localImages = new Map<string, Promise<string>>()
  const embed = (url: string) => {
    let pending = localImages.get(url)
    if (!pending) {
      pending = readDocumentImage(url).then(blobDataUrl)
      localImages.set(url, pending)
    }
    return pending
  }

  const visit = async (node: unknown): Promise<unknown> => {
    if (!isNodeRecord(node) || !Array.isArray(node.children)) return node
    const children = await Promise.all(node.children.map(visit))
    if (node.type === "entry") {
      const next: Record<string, unknown> = { ...node, children }
      for (const field of ["logo", "image"] as const) {
        const url = safeMediaUrl(node[field])
        if (url && !/^(?:data:|https?:)/i.test(url)) next[field] = await embed(url)
      }
      return next
    }
    if (node.type !== "img") return { ...node, children }
    const url = safeMediaUrl(node.url ?? node.imageUrl)
    if (!url || /^(?:data:|https?:)/i.test(url)) return { ...node, children }
    return { ...node, url: await embed(url), children }
  }
  return await Promise.all(value.map(visit)) as Value
}
