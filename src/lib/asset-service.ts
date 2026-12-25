import { safeMediaUrl } from "./media-policy"
import { servedMarker } from "./served-app"

export async function readDocumentImage(url: string): Promise<Blob> {
  const safeUrl = safeMediaUrl(url)
  if (!safeUrl || /^(?:https?:|data:)/i.test(safeUrl)) throw new Error("Expected a local image.")
  const served = servedMarker()
  const response = await fetch(safeUrl, {
    redirect: "error",
    headers: served && !safeUrl.startsWith("blob:") ? { "x-underleaf-key": served.key } : undefined,
  })
  if (!response.ok) throw new Error(`Could not read the image ${url}.`)
  const blob = await response.blob()
  if (!blob.type.startsWith("image/")) throw new Error(`Could not read the image ${url}.`)
  return blob
}
