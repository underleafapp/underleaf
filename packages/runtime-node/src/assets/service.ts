import type { AssetServicePort, AssetReference } from "@underleaf/application-core/runtime-workflows"
import type { DocumentOperationService } from "@underleaf/application-core/operations"
import type { DocumentRepository, RepositoryDocument, OperationActor, OperationSuccessResult } from "@underleaf/application-core/documents"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { captureDocumentAssets, documentImageReferences } from "./capture"
import { canRenderImageDirectly, normalizeImageBytes } from "./normalize"
import { AuthService } from "../auth/service"
import { RuntimeError, checkAbort } from "../errors"
import { fileDigest } from "../files/io"

const MAX_ASSET_BYTES = 25 * 1024 * 1024

function decodeSvg(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch (cause) {
    throw new RuntimeError("INVALID_INPUT", "SVG images must contain valid UTF-8 text.", { cause })
  }
}

function validateImage(bytes: Uint8Array, mimeType: string): void {
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > MAX_ASSET_BYTES) throw new RuntimeError("INVALID_INPUT", "Images must contain between one byte and 25 MiB.")
  const prefix = Buffer.from(bytes.subarray(0, 20))
  const svgSource = mimeType === "image/svg+xml" ? decodeSvg(bytes) : undefined
  const valid = mimeType === "image/png" ? prefix.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : (mimeType === "image/jpeg" || mimeType === "image/jpg") ? prefix[0] === 255 && prefix[1] === 216 && prefix[2] === 255
    : mimeType === "image/gif" ? /^GIF8[79]a/.test(prefix.toString("ascii"))
    : mimeType === "image/webp" ? prefix.subarray(0, 4).toString("ascii") === "RIFF" && prefix.subarray(8, 12).toString("ascii") === "WEBP"
  : mimeType === "image/svg+xml" ? /^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(svgSource ?? "") : false
  if (!valid) throw new RuntimeError("INVALID_INPUT", "The image bytes do not match the declared MIME type.")
  if (svgSource !== undefined) {
    const source = svgSource
    if (/<!DOCTYPE|<!ENTITY|<\s*script\b|<\s*foreignObject\b|\son[a-z]+\s*=|@import/i.test(source)) {
      throw new RuntimeError("INVALID_INPUT", "SVG images must not execute code or load external files.")
    }
    for (const match of source.matchAll(/\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      const value = match[1] ?? match[2] ?? match[3] ?? ""
      if (!value.startsWith("#")) throw new RuntimeError("INVALID_INPUT", "SVG images must not execute code or load external files.")
    }
    for (const match of source.matchAll(/url\(\s*(["']?)([^)"']+)\1\s*\)/gi)) {
      if (!match[2]?.trim().startsWith("#")) throw new RuntimeError("INVALID_INPUT", "SVG images must not execute code or load external files.")
    }
  }
}

async function prepareImage(
  bytes: Uint8Array,
  mimeType: string,
  fileName: string | undefined,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? ""
  if (canRenderImageDirectly(normalizedMime)) {
    validateImage(bytes, normalizedMime)
    // A signature check alone accepts truncated PNG/JPEG/GIF/WebP/SVG files.
    // Decode them in the killable image worker before persisting bytes so an
    // upload cannot create a document image that every later render rejects.
    await normalizeImageBytes(bytes, normalizedMime, fileName || "uploaded-image", signal ? { signal } : undefined)
    return { bytes, mimeType: normalizedMime }
  }
  const image = await normalizeImageBytes(bytes, normalizedMime, fileName || "uploaded-image", signal ? { signal } : undefined)
  if (image.bytes.byteLength > MAX_ASSET_BYTES) {
    throw new RuntimeError("INVALID_INPUT", "The normalized image exceeds the 25 MiB asset limit.")
  }
  return { bytes: image.bytes, mimeType: image.mimeType }
}

export class AssetService implements AssetServicePort {
  constructor(private readonly root: string, private readonly repository: DocumentRepository, private readonly operations: DocumentOperationService, private readonly auth: AuthService) {}
  private async snapshot(target: DocumentTarget, signal?: AbortSignal): Promise<RepositoryDocument> {
    const value = await this.repository.read(target, undefined, signal)
    if (value.kind !== "found") throw new RuntimeError("TARGET_NOT_FOUND", "The document could not be read.")
    return value.snapshot
  }
  async list(request: Parameters<AssetServicePort["list"]>[0], signal?: AbortSignal) {
    const snapshot = await this.snapshot(request.target, signal)
    const captured = await captureDocumentAssets(snapshot.document, request.target, { root: this.root, auth: this.auth, signal })
    const start = request.cursor ? captured.findIndex(asset => asset.assetId === request.cursor) + 1 : 0
    if (request.cursor && !start) throw new RuntimeError("INVALID_INPUT", "The asset list changed. Restart the list.")
    const assets: AssetReference[] = captured.slice(start, start + request.limit).map(({ bytes, ...metadata }) => ({ ...metadata, byteLength: bytes.byteLength }))
    const truncated = start + assets.length < captured.length
    return { assets, truncated, ...(truncated && assets.length ? { nextCursor: assets[assets.length - 1].assetId } : {}) }
  }
  async read(request: Parameters<AssetServicePort["read"]>[0], signal?: AbortSignal) {
    const snapshot = await this.snapshot(request.target, signal)
    const asset = (await captureDocumentAssets(snapshot.document, request.target, { root: this.root, auth: this.auth, signal })).find(value => value.assetId === request.assetId)
    if (!asset) throw new RuntimeError("ASSET_MISSING", "The selected asset is no longer in this document.")
    const { bytes, ...metadata } = asset
    return { asset: { ...metadata, byteLength: bytes.byteLength }, bytes }
  }
  private async applied(request: Parameters<AssetServicePort["add"]>[0], actor: OperationActor, operation: { name: string; args: Record<string, unknown> }, signal?: AbortSignal): Promise<OperationSuccessResult> {
    checkAbort(signal)
    const result = await this.operations.apply({ apiVersion: 1, target: request.target, expectedRevision: request.expectedRevision, operationId: request.operationId, operations: [operation] }, actor, signal)
    if (!result.ok) throw new RuntimeError(result.error.code, result.error.message, { retryable: result.error.retryable })
    return result
  }
  async add(request: Parameters<AssetServicePort["add"]>[0], actor: OperationActor, signal?: AbortSignal) {
    const image = await prepareImage(request.bytes, request.mimeType, request.fileName, signal)
    const url = `data:${image.mimeType};base64,${Buffer.from(image.bytes).toString("base64")}`
    return this.applied(request, actor, { name: "insertNodes", args: { nodes: [{ id: request.nodeId, type: "img", url, ...(request.fileName ? { name: request.fileName } : {}), children: [{ text: "" }] }] } }, signal)
  }
  async replace(request: Parameters<AssetServicePort["replace"]>[0], actor: OperationActor, signal?: AbortSignal) {
    const image = await prepareImage(request.bytes, request.mimeType, request.fileName, signal)
    const asset = await this.read({ target: request.target, assetId: request.assetId }, signal)
    const url = `data:${image.mimeType};base64,${Buffer.from(image.bytes).toString("base64")}`
    return this.applied({ ...request, nodeId: asset.asset.nodeId }, actor, { name: "setElementProperties", args: { nodeId: asset.asset.nodeId, properties: { url } } }, signal)
  }
  async remove(request: Parameters<AssetServicePort["remove"]>[0], actor: OperationActor, signal?: AbortSignal) {
    const snapshot = await this.snapshot(request.target, signal)
    const ref = documentImageReferences(snapshot.document).find(ref => request.assetId.startsWith(`${ref.nodeId}:`))
    if (!ref) throw new RuntimeError("ASSET_MISSING", "The selected asset is no longer referenced by this document.")
    const asset = await this.read({ target: request.target, assetId: request.assetId }, signal)
    if (fileDigest(asset.bytes) !== asset.asset.sha256) throw new RuntimeError("ASSET_MISSING", "The image changed after capture.")
    const result = await this.operations.apply({ apiVersion: 1, target: request.target, expectedRevision: request.expectedRevision, operationId: request.operationId, operations: [{ name: "removeNodes", args: { nodeIds: [ref.nodeId] } }] }, actor, signal)
    if (!result.ok) throw new RuntimeError(result.error.code, result.error.message, { retryable: result.error.retryable })
    return result
  }
}
