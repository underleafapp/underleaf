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

function fontMimeFor(path: string, bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null
  const tag = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!)
  if (tag === "OTTO") return "font/otf"
  if (tag === "wOF2") return "font/woff2"
  if (tag === "wOFF") return "font/woff"
  const sfnt = (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0) || tag === "true"
  if (sfnt) return /\.otf$/i.test(path) ? "font/otf" : "font/ttf"
  return null
}

/** Reads a bundled `/fonts/...` file and checks font magic bytes before returning it. */
export async function readDocumentFont(path: string): Promise<{ data: ArrayBuffer; mime: string } | null> {
  if (!path.startsWith("/fonts/") || path.includes("..")) return null
  const served = servedMarker()
  const response = await fetch(path, {
    redirect: "error",
    headers: served ? { "x-underleaf-key": served.key } : undefined,
  })
  if (!response.ok) return null
  const data = await response.arrayBuffer()
  const mime = fontMimeFor(path, new Uint8Array(data, 0, Math.min(4, data.byteLength)))
  return mime ? { data, mime } : null
}
