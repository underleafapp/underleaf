import { z } from "zod"
import type { DocumentRepository, RepositoryReadOutcome } from "@underleaf/application-core/documents"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { OPERATION_ENVELOPE_SCHEMA, type OperationEnvelope } from "@underleaf/contracts/agent/operations"
import { OPERATION_RESULT_SCHEMA, type OperationResult } from "@underleaf/contracts/agent/results"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { documentRevision } from "@underleaf/document-core/digest"
import { RuntimeError } from "../errors"
import { AuthService } from "../auth/service"
import { cloudWireTarget, connectionResult } from "./targets"

const readSchema = UNDERLEAF_DOCUMENT_SCHEMA.and(z.object({ _version: z.number().int().positive() }))
/** Cloud mutations execute the authoritative service server-side, never a client read/write cycle. */
export class CloudDocuments implements DocumentRepository {
  constructor(readonly auth = new AuthService()) {}
  async read(target: DocumentTarget, options?: { minimumServerVersion?: number }, signal?: AbortSignal): Promise<RepositoryReadOutcome> {
    if (target.kind !== "cloud") throw new RuntimeError("WRONG_TARGET", "Cloud document access needs a cloud target.")
    try {
      const value = await this.auth.request(target.profile, `/api/drafts/${encodeURIComponent(target.documentId)}${options?.minimumServerVersion ? `?minimumVersion=${options.minimumServerVersion}` : ""}`, readSchema, { signal })
      return { kind: "found", snapshot: { target, document: UNDERLEAF_DOCUMENT_SCHEMA.parse(value), revision: await documentRevision(value), serverVersion: value._version, writable: true } }
    } catch (error) {
      if (error instanceof RuntimeError && error.status === 404) return { kind: "not-found" }
      if (error instanceof RuntimeError && error.status === 425) return { kind: "version-not-visible" }
      throw error
    }
  }
  async apply(envelope: OperationEnvelope, signal?: AbortSignal): Promise<OperationResult> {
    const request = OPERATION_ENVELOPE_SCHEMA.parse(envelope)
    if (request.target.kind !== "cloud") throw new RuntimeError("WRONG_TARGET", "Cloud operations need a cloud target.")
    try {
      const result = await this.auth.request(request.target.profile, `/api/agent/documents/${encodeURIComponent(request.target.documentId)}/operations`, OPERATION_RESULT_SCHEMA, { method: "POST", body: { ...request, target: cloudWireTarget(request.target) }, signal })
      return connectionResult(result, request.target.profile, request.target.documentId)
    } catch (error) {
      if (error instanceof RuntimeError && ["STORAGE_UNAVAILABLE", "TIMEOUT", "COMMIT_UNKNOWN"].includes(error.code) && error.retryable) {
        return { apiVersion: 1, ok: false, operationId: request.operationId, target: request.target, error: { code: "COMMIT_UNKNOWN", message: "The write response was lost. Query the operation ID before retrying.", retryable: true, recoveryAction: "Read this operation's receipt, then retry the same request with the same operation ID if needed." } }
      }
      throw error
    }
  }
  async findMutationReceipt(target: DocumentTarget, operationId: string, signal?: AbortSignal) {
    if (target.kind !== "cloud") throw new RuntimeError("WRONG_TARGET", "Cloud operation recovery needs a cloud target.")
    const receiptSchema = z.object({ operationId: z.string(), requestHash: z.string(), recordedAt: z.string(), result: OPERATION_RESULT_SCHEMA }).refine(value => value.result.ok)
    try {
      const value = await this.auth.request(target.profile, `/api/agent/operations/${encodeURIComponent(operationId)}?documentId=${encodeURIComponent(target.documentId)}&profile=personal`, receiptSchema, { signal })
      if (!value.result.ok) throw new RuntimeError("STORAGE_UNAVAILABLE", "The operation receipt is invalid.")
      return { ...value, result: connectionResult(value.result, target.profile, target.documentId) }
    } catch (error) { if (error instanceof RuntimeError && error.status === 404) return null; throw error }
  }
  async commitMutation(): Promise<never> {
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Cloud mutations must use the authoritative cloud operation endpoint.")
  }
}
