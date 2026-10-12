import { z } from "zod"
import type { DocumentLifecyclePort, DocumentListRequest, DocumentListResult, OperationActor } from "@underleaf/application-core/documents"
import { DOCUMENT_TARGET_SCHEMA, type DocumentTarget } from "@underleaf/contracts/agent/targets"
import { OPERATION_RESULT_SCHEMA } from "@underleaf/contracts/agent/results"
import { RuntimeError } from "../errors"
import { AuthService } from "../auth/service"
import { cloudWireTarget, connectionResult, connectionTarget } from "./targets"

const summarySchema = z.object({ target: DOCUMENT_TARGET_SCHEMA, title: z.string(), updatedAt: z.string(), revision: z.string(), serverVersion: z.number().int().positive().optional(), starred: z.boolean(), trashed: z.boolean() })
const listSchema = z.object({ documents: z.array(summarySchema), nextCursor: z.string().optional(), truncated: z.boolean() })

export class CloudLifecycle implements DocumentLifecyclePort {
  constructor(private readonly auth = new AuthService()) {}
  private cloud(target: DocumentTarget): Extract<DocumentTarget, { kind: "cloud" }> {
    if (target.kind !== "cloud") throw new RuntimeError("WRONG_TARGET", "Choose a cloud document for this operation.")
    return target
  }
  async list(request: DocumentListRequest, _actor: OperationActor, signal?: AbortSignal): Promise<DocumentListResult> {
    if (request.scope.kind !== "cloud") throw new RuntimeError("WRONG_TARGET", "Choose a cloud collection.")
    const profile = request.scope.profile
    const query = new URLSearchParams({ profile: "personal", limit: String(request.limit), includeTrashed: String(request.includeTrashed ?? false) })
    if (request.query) query.set("query", request.query)
    if (request.cursor) query.set("cursor", request.cursor)
    const result = await this.auth.request(profile, `/api/agent/documents?${query}`, listSchema, { signal })
    return { ...result, documents: result.documents.map(document => ({ ...document, target: connectionTarget(document.target, profile) })) }
  }
  async create(request: Parameters<DocumentLifecyclePort["create"]>[0], signal?: AbortSignal) {
    if (request.scope.kind !== "cloud") throw new RuntimeError("WRONG_TARGET", "Choose a cloud collection.")
    const value = await this.auth.request(request.scope.profile, "/api/agent/documents", OPERATION_RESULT_SCHEMA, { method: "POST", body: { scope: { kind: "cloud", profile: "personal" }, operationId: request.operationId, ...("document" in request ? { document: request.document } : { title: request.title }) }, signal })
    if (!value.ok) throw new RuntimeError(value.error.code, value.error.message, { retryable: value.error.retryable, details: value.error.details })
    return connectionResult(value, request.scope.profile)
  }
  private async mutation(request: Parameters<DocumentLifecyclePort["trash"]>[0], action: string, extra: Record<string, unknown> = {}, signal?: AbortSignal) {
    const target = this.cloud(request.target)
    const value = await this.auth.request(target.profile, `/api/agent/documents/${encodeURIComponent(target.documentId)}${action === "delete" ? "" : `/${action}`}`, OPERATION_RESULT_SCHEMA, { method: action === "delete" ? "DELETE" : "POST", body: { target: cloudWireTarget(target), operationId: request.operationId, expectedRevision: request.expectedRevision, ...extra }, signal })
    if (!value.ok) throw new RuntimeError(value.error.code, value.error.message, { retryable: value.error.retryable, details: value.error.details })
    return connectionResult(value, target.profile, target.documentId)
  }
  rename(request: Parameters<DocumentLifecyclePort["rename"]>[0], signal?: AbortSignal) { return this.mutation(request, "rename", { title: request.title }, signal) }
  setStarred(request: Parameters<DocumentLifecyclePort["setStarred"]>[0], signal?: AbortSignal) { return this.mutation(request, "star", { starred: request.starred }, signal) }
  trash(request: Parameters<DocumentLifecyclePort["trash"]>[0], signal?: AbortSignal) { return this.mutation(request, "trash", {}, signal) }
  restore(request: Parameters<DocumentLifecyclePort["restore"]>[0], signal?: AbortSignal) { return this.mutation(request, "restore", {}, signal) }
  delete(request: Parameters<DocumentLifecyclePort["delete"]>[0], signal?: AbortSignal) { return this.mutation(request, "delete", {}, signal) }
  async duplicate(request: Parameters<DocumentLifecyclePort["duplicate"]>[0], signal?: AbortSignal) {
    const target = this.cloud(request.target)
    const value = await this.auth.request(target.profile, `/api/agent/documents/${encodeURIComponent(target.documentId)}/duplicate`, OPERATION_RESULT_SCHEMA, { method: "POST", body: { target: cloudWireTarget(target), operationId: request.operationId, expectedRevision: request.expectedRevision }, signal })
    if (!value.ok) throw new RuntimeError(value.error.code, value.error.message, { retryable: value.error.retryable, details: value.error.details })
    return connectionResult(value, target.profile)
  }
}
