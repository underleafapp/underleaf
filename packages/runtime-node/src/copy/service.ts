import path from "node:path"
import { createHash } from "node:crypto"
import type { DocumentCopyPort } from "@underleaf/application-core/runtime-workflows"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { digest, documentRevision } from "@underleaf/document-core/digest"
import { CloudDocuments } from "../cloud/documents"
import { CloudLifecycle } from "../cloud/lifecycle"
import { AuthService } from "../auth/service"
import { LocalDocumentRepository } from "../documents/local-repository"
import { captureDocumentAssets } from "../assets/capture"
import { fileDigest, writeAtomicFile } from "../files/io"
import { resolveProjectPath } from "../files/paths"
import { RuntimeError } from "../errors"

type CloudTarget = Extract<DocumentTarget, { kind: "cloud" }>
type LocalTarget = Extract<DocumentTarget, { kind: "local" }>

const localBytes = (document: UnderleafDocument) => new TextEncoder().encode(`${JSON.stringify(document, null, 2)}\n`)
const UNCERTAIN_WRITE = ["CANCELLED", "TIMEOUT", "STORAGE_UNAVAILABLE", "COMMIT_UNKNOWN"]

/** Replace every image URL with its captured bytes so the copy depends on nothing outside itself. */
function embedImages(document: UnderleafDocument, assets: readonly { nodeId: string; mimeType: string; bytes: Uint8Array }[]): UnderleafDocument {
  const byNode = new Map(assets.map(asset => [asset.nodeId, `data:${asset.mimeType};base64,${Buffer.from(asset.bytes).toString("base64")}`]))
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit)
    if (!value || typeof value !== "object") return value
    const node = value as Record<string, unknown>
    const children = Array.isArray(node.children) ? node.children.map(visit) : node.children
    const url = typeof node.id === "string" ? byNode.get(node.id) : undefined
    if (node.type !== "img" || !url) return { ...node, ...(Array.isArray(children) ? { children } : {}) }
    return { ...node, url, ...(typeof node.imageUrl === "string" ? { imageUrl: url } : {}), ...(typeof node.preview === "string" ? { preview: url } : {}), ...(Array.isArray(children) ? { children } : {}) }
  }
  return UNDERLEAF_DOCUMENT_SCHEMA.parse({ ...document, content: visit(document.content) })
}

/** A retry with the same operation ID must create the same document, so its ID derives from that operation. */
function copyDocumentId(operationId: string): string {
  const hex = createHash("sha256").update(`underleaf-copy:${operationId}`).digest("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

/**
 * One-way copies between project files and cloud documents. A copy never
 * links the two: after it completes they are independent documents.
 */
export class DocumentCopyService implements DocumentCopyPort {
  private readonly local: LocalDocumentRepository
  private readonly lifecycle: CloudLifecycle
  private readonly auth: AuthService

  constructor(private readonly root: string, private readonly cloud: CloudDocuments, lifecycle?: CloudLifecycle) {
    this.root = path.resolve(root)
    this.local = new LocalDocumentRepository(this.root)
    this.auth = cloud.auth
    this.lifecycle = lifecycle ?? new CloudLifecycle(this.auth)
  }

  protected captureAssets(...args: Parameters<typeof captureDocumentAssets>) {
    return captureDocumentAssets(...args)
  }

  async toCloud(request: Parameters<DocumentCopyPort["toCloud"]>[0], signal?: AbortSignal): ReturnType<DocumentCopyPort["toCloud"]> {
    const file = await resolveProjectPath(this.root, request.localTarget.path)
    const localTarget: LocalTarget = { kind: "local", path: file }
    const result = await this.local.read(localTarget, undefined, signal)
    if (result.kind !== "found") throw new RuntimeError("TARGET_NOT_FOUND", "The local source document does not exist.")
    const assets = await this.captureAssets(result.snapshot.document, localTarget, { root: this.root, auth: this.auth, signal })
    const document = embedImages({ ...result.snapshot.document, id: copyDocumentId(request.operationId) }, assets)
    const scope = { kind: "cloud" as const, profile: request.profile }
    try {
      const created = await this.lifecycle.create({ scope, operationId: request.operationId, document, actor: { source: "internal" } }, signal)
      if (created.target.kind !== "cloud" || created.serverVersion === undefined) {
        throw new RuntimeError("COMMIT_UNKNOWN", "The cloud created the document without a durable version. Retry with the same operation ID.", { retryable: true })
      }
      return { target: created.target, revision: created.revision, serverVersion: created.serverVersion }
    } catch (error) {
      if (!(error instanceof RuntimeError) || !UNCERTAIN_WRITE.includes(error.code)) throw error
      return this.recoverCreate(document, request.profile, request.operationId, error)
    }
  }

  /** An uncertain create may still have committed; its durable receipt is the only safe answer. */
  private async recoverCreate(document: UnderleafDocument, profile: string, operationId: string, cause: RuntimeError): ReturnType<DocumentCopyPort["toCloud"]> {
    const target: CloudTarget = { kind: "cloud", profile, documentId: document.id }
    const receipt = await this.cloud.findMutationReceipt(target, operationId).catch(error => {
      if (error instanceof RuntimeError && error.status === 404) return null
      throw error
    })
    if (!receipt) throw cause
    const expectedHash = await digest({ scope: { kind: "cloud", profile: "personal" }, operationId, document })
    if (receipt.requestHash !== expectedHash) throw new RuntimeError("OPERATION_ID_REUSED", "The cloud create operation ID belongs to a different document.")
    const result = receipt.result
    if (!result.ok || result.serverVersion === undefined || result.target?.kind !== "cloud") throw new RuntimeError("STORAGE_UNAVAILABLE", "The cloud create receipt is invalid.")
    return { target: result.target, revision: result.revision, serverVersion: result.serverVersion }
  }

  async toFile(request: Parameters<DocumentCopyPort["toFile"]>[0], signal?: AbortSignal): ReturnType<DocumentCopyPort["toFile"]> {
    const file = await resolveProjectPath(this.root, request.destinationPath, true)
    const remote = await this.cloud.read(request.cloudTarget, undefined, signal)
    if (remote.kind === "not-found") throw new RuntimeError("TARGET_NOT_FOUND", "The selected cloud document does not exist.")
    if (remote.kind !== "found") throw new RuntimeError("VERSION_NOT_YET_VISIBLE", "The cloud document is not visible yet. Retry the copy.", { retryable: true })
    const assets = await this.captureAssets(remote.snapshot.document, request.cloudTarget, { root: this.root, auth: this.auth, signal })
    const document = embedImages(remote.snapshot.document, assets)
    const data = localBytes(document)
    await writeAtomicFile(file, data, { overwrite: request.overwrite ?? false, signal })
    return { target: { kind: "local", path: file }, revision: await documentRevision(document), fileDigest: fileDigest(data) }
  }
}
