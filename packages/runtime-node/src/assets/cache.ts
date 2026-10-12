import path from "node:path"
import { z } from "zod"
import type { DocumentAsset } from "@underleaf/application-core/render"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { documentRevision } from "@underleaf/document-core/digest"
import { readBoundedFile, writeAtomicFile, fileDigest } from "../files/io"
import { resolveProjectPath } from "../files/paths"
import { RuntimeError, hasErrorCode } from "../errors"

const cachedSchema = z.object({ nodeId: z.string(), sourceUrl: z.string(), assetId: z.string(), mimeType: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/), width: z.number().optional(), height: z.number().optional() }).strict()
const manifestSchema = z.object({ version: z.literal(1), documentId: z.string(), revision: z.string(), assets: z.array(cachedSchema).max(100) }).strict()
const cacheDirectory = (file: string) => path.join(path.dirname(file), `.${path.basename(file)}.assets`)
const key = (revision: string) => revision.replace(/^sha256:/, "")
function urls(content: unknown): Map<string, string> {
  const result = new Map<string, string>(), pending: unknown[] = [content]
  while (pending.length) {
    const value = pending.pop()
    if (Array.isArray(value)) pending.push(...value)
    else if (value && typeof value === "object") {
      if ("type" in value && value.type === "img" && "id" in value && typeof value.id === "string") {
        const url = "url" in value && typeof value.url === "string" ? value.url
          : "imageUrl" in value && typeof value.imageUrl === "string" ? value.imageUrl
          : "preview" in value && typeof value.preview === "string" ? value.preview
          : undefined
        if (url) result.set(value.id, url)
      }
      if ("children" in value) pending.push(value.children)
    }
  }
  return result
}

/** Per-revision manifests preserve cloud image URLs while making linked files usable offline. */
export async function cacheDocumentAssets(file: string, document: UnderleafDocument, assets: readonly DocumentAsset[], signal?: AbortSignal): Promise<void> {
  const revision = await documentRevision(document), sources = urls(document.content), directory = cacheDirectory(file)
  const metadata = []
  for (const { bytes, ...asset } of assets) {
    if (fileDigest(bytes) !== asset.sha256) throw new RuntimeError("DOCUMENT_INVALID", "Asset bytes changed before caching.")
    const sourceUrl = sources.get(asset.nodeId)
    if (!sourceUrl) throw new RuntimeError("DOCUMENT_INVALID", "An asset is not referenced by its captured document.")
    await writeAtomicFile(path.join(directory, `${asset.sha256}.bin`), bytes, { overwrite: true, signal })
    metadata.push({ ...asset, sourceUrl })
  }
  await writeAtomicFile(path.join(directory, `${key(revision)}.json`), new TextEncoder().encode(JSON.stringify(manifestSchema.parse({ version: 1, documentId: document.id, revision, assets: metadata }))), { overwrite: true, signal })
}

export async function readCachedAssets(root: string, file: string, document: UnderleafDocument, signal?: AbortSignal): Promise<Map<string, DocumentAsset>> {
  const revision = await documentRevision(document), directory = cacheDirectory(file), sources = urls(document.content)
  let manifest: z.infer<typeof manifestSchema>
  try { manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(await readBoundedFile(await resolveProjectPath(root, path.join(directory, `${key(revision)}.json`)), 1_000_000, signal)))) }
  catch (cause) { if (hasErrorCode(cause, "ENOENT") || cause instanceof RuntimeError && cause.code === "TARGET_NOT_FOUND") return new Map(); throw new RuntimeError("STORAGE_UNAVAILABLE", "The linked document's image cache could not be read.", { cause }) }
  if (manifest.documentId !== document.id || manifest.revision !== revision) throw new RuntimeError("DOCUMENT_INVALID", "The image cache belongs to another document revision.")
  const result = new Map<string, DocumentAsset>()
  for (const metadata of manifest.assets) {
    if (sources.get(metadata.nodeId) !== metadata.sourceUrl) continue
    const bytes = await readBoundedFile(await resolveProjectPath(root, path.join(directory, `${metadata.sha256}.bin`)), 25 * 1024 * 1024, signal)
    if (fileDigest(bytes) !== metadata.sha256) throw new RuntimeError("ASSET_MISSING", "A cached image is damaged. Pull the cloud document again to repair it.")
    const { sourceUrl: _url, ...asset } = metadata
    result.set(asset.nodeId, { ...asset, bytes })
  }
  return result
}
