import type { DocumentOperationService } from "@underleaf/application-core/operations"
import type { DocumentLifecycleService } from "@underleaf/application-core/lifecycle"
import type { OperationActor } from "@underleaf/application-core/documents"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { digest } from "@underleaf/document-core/digest"
import { LocalLifecycle } from "../documents/local-lifecycle"
import { RuntimeError } from "../errors"
import type { NodeImportCommit } from "./service"

export function createImportCommit(operations: DocumentOperationService, lifecycle: DocumentLifecycleService, local: LocalLifecycle, actor: OperationActor): NodeImportCommit {
  return async (review, request, context) => {
    const assets = new Map(review.assets.map(asset => [asset.assetId, asset]))
    const embed = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(embed)
      if (!value || typeof value !== "object") return value
      const node = value as Record<string, unknown>
      if (node.type === "img" && typeof node.url === "string" && node.url.startsWith("underleaf-asset://")) {
        const asset = assets.get(node.url.slice("underleaf-asset://".length))
        if (!asset || asset.nodeId !== node.id) throw new RuntimeError("ASSET_MISSING", "An import image no longer matches its reviewed asset.")
        return { ...node, url: `data:${asset.mimeType};base64,${Buffer.from(asset.bytes).toString("base64")}` }
      }
      return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, embed(child)]))
    }
    const state = { ...review.candidate, content: embed(review.candidate.content) }
    if (request.target) {
      const result = await operations.apply({ apiVersion: 1, target: request.target, operationId: request.operationId, expectedRevision: request.expectedRevision, operations: [{ name: "replaceDocumentState", args: { state } }] }, actor, context?.signal)
      if (!result.ok) throw new RuntimeError(result.error.code, result.error.message, { retryable: result.error.retryable })
      return { target: result.target, revision: result.revision, ...(result.serverVersion ? { serverVersion: result.serverVersion } : {}) }
    }
    if (!request.destination) throw new RuntimeError("TARGET_REQUIRED", "Choose where to create the imported document.")
    // Both identity and timestamps are retry-stable across one-shot CLI calls.
    const timestamp = review.createdAt
    const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({ version: 2, schemaRevision: 2, id: `import-${(await digest({ reviewId: review.reviewId, operationId: request.operationId })).slice(0, 40)}`, ...state, createdAt: timestamp, updatedAt: timestamp })
    if (request.destination.kind === "local") return local.createAt({ kind: "local", path: request.destination.path }, document, request.operationId, context?.signal)
    return lifecycle.create({ scope: request.destination, document, operationId: request.operationId }, actor, context?.signal)
  }
}
