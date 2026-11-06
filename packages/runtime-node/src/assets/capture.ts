import path from "node:path"
import type { DocumentAsset } from "@underleaf/application-core/render"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { AuthService } from "../auth/service"
import { readBoundedFile, fileDigest } from "../files/io"
import { resolveProjectPath } from "../files/paths"
import { RuntimeError, checkAbort } from "../errors"
import { downloadPublicImage } from "./public-download"

interface ImageReference { nodeId: string; url: string }
const MAX_ASSET_BYTES = 25 * 1024 * 1024
const MAX_TOTAL_ASSET_BYTES = 128 * 1024 * 1024

export function documentImageReferences(document: UnderleafDocument): ImageReference[] {
  const refs: ImageReference[] = []
  const stack: unknown[] = [...document.content]
  while (stack.length) {
    const node = stack.pop()
    if (!node || typeof node !== "object") continue
    if ("type" in node && node.type === "img" && "id" in node && typeof node.id === "string") {
      const url = "url" in node && typeof node.url === "string" ? node.url
        : "imageUrl" in node && typeof node.imageUrl === "string" ? node.imageUrl
        : "preview" in node && typeof node.preview === "string" ? node.preview
        : undefined
      if (url) refs.push({ nodeId: node.id, url })
    }
    if ("children" in node && Array.isArray(node.children)) stack.push(...node.children)
  }
  return refs
}
function dataImage(url: string): { bytes: Uint8Array; mimeType: string } {
  const match = /^data:(image\/(?:png|jpeg|jpg|gif|webp|svg\+xml|avif|heic|heif|bmp|tiff));base64,([a-zA-Z0-9+/]*={0,2})$/.exec(url)
  if (!match) throw new RuntimeError("ASSET_MISSING", "An embedded image is invalid or exceeds the supported size.")
  const encoded = match[2]
  const maxEncodedBytes = Math.ceil(MAX_ASSET_BYTES / 3) * 4
  if (encoded.length > maxEncodedBytes) throw new RuntimeError("ASSET_MISSING", "An embedded image exceeds the 25 MiB limit.")
  const paddingBytes = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0
  const decodedLength = Math.floor(encoded.length * 3 / 4) - paddingBytes
  if (decodedLength > MAX_ASSET_BYTES) throw new RuntimeError("ASSET_MISSING", "An embedded image exceeds the 25 MiB limit.")
  const bytes = Buffer.from(encoded, "base64")
  if (!bytes.byteLength || bytes.byteLength > MAX_ASSET_BYTES || bytes.toString("base64") !== encoded) throw new RuntimeError("ASSET_MISSING", "An embedded image is malformed or exceeds the 25 MiB limit.")
  return { bytes, mimeType: match[1] }
}
async function responseBytes(response: Response, signal?: AbortSignal): Promise<Uint8Array> {
  if (!response.ok || !response.body) throw new RuntimeError("ASSET_MISSING", "A document image could not be downloaded.", { status: response.status })
  const reader = response.body.getReader(), chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      checkAbort(signal)
      const next = await reader.read()
      if (next.done) return Buffer.concat(chunks, size)
      size += next.value.byteLength
      if (size > MAX_ASSET_BYTES) throw new RuntimeError("ASSET_MISSING", "A document image exceeds the 25 MiB limit.")
      chunks.push(next.value)
    }
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock() }
}


/** Freeze image bytes before rendering so a changing URL cannot alter a captured revision. */
export async function captureDocumentAssets(document: UnderleafDocument, target: DocumentTarget, options: { root: string; auth: AuthService; fetch?: typeof fetch; signal?: AbortSignal }): Promise<DocumentAsset[]> {
  const assets: DocumentAsset[] = []
  const fetchPort = options.fetch ?? fetch
  const refs = documentImageReferences(document)
  const localFile = target.kind === "local" ? await resolveProjectPath(options.root, target.path) : undefined
  if (refs.length > 100) throw new RuntimeError("INVALID_INPUT", "A render supports at most 100 image assets.")
  let total = 0
  for (const ref of refs) {
    checkAbort(options.signal)
    let data: { bytes: Uint8Array; mimeType: string }
    if (ref.url.startsWith("data:")) data = dataImage(ref.url)
    else if (target.kind === "local" && !/^[a-z][a-z0-9+.-]*:|^\/\/|^\/api\//i.test(ref.url)) {
      let file: string
      try { file = await resolveProjectPath(options.root, path.resolve(path.dirname(localFile ?? options.root), ref.url)) }
      catch (cause) {
        if (!(cause instanceof RuntimeError) || cause.code !== "TARGET_NOT_FOUND") throw cause
        throw new RuntimeError("ASSET_MISSING", `Image ${ref.nodeId} points to "${ref.url}", which is not a file next to the document.${ref.url.startsWith("#") ? " To refer to a figure, write @id in a paragraph instead of an image." : ""}`, { cause })
      }
      const extension = file.split(".").pop()?.toLowerCase()
      const mime = extension && {
        png: "image/png",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        svg: "image/svg+xml",
        webp: "image/webp",
        gif: "image/gif",
        avif: "image/avif",
        heic: "image/heic",
        heif: "image/heif",
        bmp: "image/bmp",
        tif: "image/tiff",
        tiff: "image/tiff",
      }[extension]
      if (!mime) throw new RuntimeError("ASSET_MISSING", "A local image has an unsupported file extension.")
      data = { bytes: await readBoundedFile(file, MAX_ASSET_BYTES, options.signal), mimeType: mime }
    } else {
      const profile = target.kind === "cloud" ? target.profile : undefined
      const connection = profile ? await options.auth.access(profile, options.signal) : undefined
      let url = new URL(ref.url, connection?.profile.apiUrl)
      let response: Response | undefined
      for (let redirect = 0; redirect < 4; redirect++) {
        const owned = connection && url.origin === connection.profile.apiUrl && url.pathname.startsWith("/api/uploads/")
        response = owned ? await fetchPort(url, { headers: { authorization: `Bearer ${connection.accessToken}` }, redirect: "manual", signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000) }) : await downloadPublicImage(url, options.signal)
        if (![301, 302, 303, 307, 308].includes(response.status)) break
        const location = response.headers.get("location")
        await response.body?.cancel()
        if (!location || redirect === 3) throw new RuntimeError("ASSET_MISSING", "An image URL returned too many redirects.")
        url = new URL(location, url)
      }
      if (!response) throw new RuntimeError("ASSET_MISSING", "An image URL could not be resolved.")
      const mimeType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()
      if (!mimeType?.startsWith("image/")) { await response.body?.cancel(); throw new RuntimeError("ASSET_MISSING", "The image URL did not return an image.") }
      data = { bytes: await responseBytes(response, options.signal), mimeType }
    }
    if (data.bytes.byteLength > MAX_ASSET_BYTES) throw new RuntimeError("ASSET_MISSING", "A document image exceeds the 25 MiB limit.")
    total += data.bytes.byteLength
    if (total > MAX_TOTAL_ASSET_BYTES) throw new RuntimeError("INVALID_INPUT", "Captured images exceed the 128 MiB render limit.")
    const sha256 = fileDigest(data.bytes)
    assets.push({ nodeId: ref.nodeId, assetId: `${ref.nodeId}:${sha256}`, sha256, ...data })
  }
  return assets
}
