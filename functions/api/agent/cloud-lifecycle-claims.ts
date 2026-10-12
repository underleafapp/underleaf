import { ApplicationServiceError } from "@underleaf/application-core/errors"
import { digest } from "@underleaf/document-core/digest"
import { createBlankDocument } from "@underleaf/document-core/create"
import type { CloudDocumentEnv } from "./cloud-repository"

interface LifecycleClaimRow { request_hash: string; target_id: string; created_at: number }

/** Allocate generated identity/time once under the database's unique creation claim. */
export async function claimLifecycleCreation(env: CloudDocumentEnv, input: {
  userId: string; resourceId: string; operationId: string; requestHash: string; prefix: "duplicate" | "document"
}): Promise<{ targetId: string; createdAt: number }> {
  const targetId = `${input.prefix}-${await digest({ userId: input.userId, sourceDocumentId: input.resourceId, operationId: input.operationId })}`
  await env.DB.prepare(`INSERT OR IGNORE INTO document_lifecycle_claims
      (user_id, resource_id, operation_id, request_hash, target_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(input.userId, input.resourceId, input.operationId, input.requestHash, targetId, Date.now()).run()
  const claim = await env.DB.prepare(`SELECT request_hash, target_id, created_at
    FROM document_lifecycle_claims WHERE user_id = ? AND resource_id = ? AND operation_id = ?`)
    .bind(input.userId, input.resourceId, input.operationId).first<LifecycleClaimRow>()
  if (!claim || !Number.isSafeInteger(claim.created_at) || claim.created_at <= 0) throw new ApplicationServiceError("STORAGE_UNAVAILABLE", "The document creation claim is invalid.", true)
  if (claim.request_hash !== input.requestHash) throw new ApplicationServiceError("OPERATION_ID_REUSED", "This operationId is already bound to a different request.")
  if (claim.target_id !== targetId) throw new ApplicationServiceError("STORAGE_UNAVAILABLE", "The document creation claim has an invalid identity.", true)
  return { targetId: claim.target_id, createdAt: claim.created_at }
}

export async function prepareCloudBlankDocument(env: CloudDocumentEnv, userId: string, request: { title: string; operationId: string }) {
  const claim = await claimLifecycleCreation(env, {
    userId, resourceId: "create:collection", operationId: request.operationId, prefix: "document",
    requestHash: await digest({ action: "createBlank", title: request.title }),
  })
  return createBlankDocument(request.title, { id: claim.targetId, createdAt: new Date(claim.createdAt).toISOString() })
}
