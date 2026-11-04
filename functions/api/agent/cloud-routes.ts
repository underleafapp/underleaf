import { createDocumentOperationService } from "@underleaf/application-core/operations"
import { documentChecker } from "./document-checker"
import { markdownOperationExpander } from "./markdown-expander"
import type { OperationActor } from "@underleaf/application-core/documents"
import { createDocumentLifecycleService } from "@underleaf/application-core/lifecycle"
import { createBoundedDocumentReader } from "@underleaf/application-core/read"
import { createCapabilityManifest } from "@underleaf/application-core/registry"
import { CAPABILITY_MANIFEST_SCHEMA } from "@underleaf/contracts/agent/capabilities"
import { OPERATION_ENVELOPE_SCHEMA } from "@underleaf/contracts/agent/operations"
import {
  BOUNDED_DOCUMENT_READ_RESULT_SCHEMA,
  OPERATION_RESULT_SCHEMA,
  type OperationResult,
} from "@underleaf/contracts/agent/results"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { z } from "zod"
import { createCloudDocumentRepository, type CloudDocumentEnv } from "./cloud-repository"
import type { AgentActor } from "../auth/agent-service"
import type { User } from "../utils/auth"
import type { Logger } from "../utils/logger"
import { decodePathSegment, parseJsonBody } from "../utils/request"
import { getCorsHeaders, json, problem } from "../utils/response"
import { createCloudDocumentLifecyclePort } from "./cloud-lifecycle"
import { applyThroughRoom, type LiveEnv } from "../live/routes"

type SessionUser = { user: User; actor?: AgentActor }

const PROFILE_SCHEMA = z.string().trim().min(1).max(64)
const DOCUMENT_ID_SCHEMA = z.string().trim().min(1).max(500)
const OPERATION_ID_SCHEMA = z.string().trim().min(1).max(128)
const MAX_OPERATION_BODY_BYTES = 2_000_000

function noStore(response: Response): Response {
  response.headers.set("Cache-Control", "no-store")
  return response
}

function queryString(request: Request, key: string, fallback: string): string | null {
  const raw = new URL(request.url).searchParams.get(key)
  if (raw === null) return fallback
  const parsed = PROFILE_SCHEMA.safeParse(raw)
  return parsed.success && parsed.data === "personal" ? parsed.data : null
}

function boundedInteger(
  request: Request,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number | null {
  const raw = new URL(request.url).searchParams.get(name)
  if (raw === null) return fallback
  if (!/^\d{1,16}$/.test(raw)) return null
  const parsed = Number(raw)
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : null
}

function responseError(request: Request, status: number, code: string, message: string): Response {
  return noStore(problem(message, status, code, getCorsHeaders(request.headers.get("Origin"))))
}

function actorFor(sessionUser: SessionUser): OperationActor {
  const actor = sessionUser.actor
  if (actor?.type === "agent") {
    return {
      source: "cli",
      principalId: sessionUser.user.id,
      ...(actor.grantId ? { grantId: actor.grantId } : {}),
    }
  }
  return { source: "website", principalId: sessionUser.user.id }
}

function operationFailure(
  code: Extract<OperationResult, { ok: false }>['error']['code'],
  message: string,
  operationId?: string,
  target?: Extract<OperationResult, { ok: true }>['target'],
): OperationResult {
  return OPERATION_RESULT_SCHEMA.parse({
    apiVersion: 1,
    ok: false,
    ...(operationId ? { operationId } : {}),
    ...(target ? { target } : {}),
    error: { code, message, retryable: false },
  })
}

export async function handleAgentCapabilities(request: Request, sessionUser: SessionUser | null): Promise<Response> {
  if (!sessionUser) return responseError(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  try {
    const manifest = CAPABILITY_MANIFEST_SCHEMA.parse(createCapabilityManifest({ supportedTargets: ["cloud"] }))
    return noStore(json(manifest, 200, getCorsHeaders(request.headers.get("Origin"))))
  } catch {
    return responseError(request, 503, "CAPABILITY_UNAVAILABLE", "Capabilities are temporarily unavailable")
  }
}

export async function handleAgentDocumentList(
  request: Request,
  env: CloudDocumentEnv,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  if (!sessionUser) return responseError(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  const url = new URL(request.url)
  const profile = queryString(request, "profile", "personal")
  const query = url.searchParams.get("query") ?? ""
  const cursor = url.searchParams.get("cursor") ?? undefined
  const limit = boundedInteger(request, "limit", 20, 1, 100)
  const includeTrashedValue = url.searchParams.get("includeTrashed")
  const includeTrashed = includeTrashedValue === "true" || includeTrashedValue === "1"
  if (!profile || query.trim().length > 200 || limit === null
    || (includeTrashedValue !== null && !["true", "false", "1", "0"].includes(includeTrashedValue))) {
    return responseError(request, 400, "INVALID_REQUEST", "Invalid document list query")
  }

  try {
    const result = await createDocumentLifecycleService(
      createCloudDocumentLifecyclePort(env, sessionUser.user.id),
    ).list({
      scope: { kind: "cloud", profile }, query, cursor, limit, includeTrashed,
    }, actorFor(sessionUser))
    const response = { documents: result.documents, ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}), truncated: result.truncated }
    return noStore(json(response, 200, getCorsHeaders(request.headers.get("Origin"))))
  } catch (error) {
    logger.error("Agent document listing failed", { userId: sessionUser.user.id, error })
    const candidate = error && typeof error === "object" ? error as { code?: unknown } : null
    if (candidate?.code === "INVALID_INPUT") return responseError(request, 400, "INVALID_CURSOR", "The document list cursor is invalid for this query")
    return responseError(request, 503, "STORAGE_UNAVAILABLE", "Documents are temporarily unavailable")
  }
}

export async function handleAgentDocumentRead(
  request: Request,
  env: CloudDocumentEnv,
  rawDocumentId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  if (!sessionUser) return responseError(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  const decodedId = rawDocumentId ? decodePathSegment(rawDocumentId) : null
  const documentId = decodedId ? DOCUMENT_ID_SCHEMA.safeParse(decodedId) : null
  const profile = queryString(request, "profile", "personal")
  const offset = boundedInteger(request, "offset", 0, 0, 1_000_000)
  const limit = boundedInteger(request, "limit", 20, 1, 100)
  const maxBytes = boundedInteger(request, "maxBytes", 250_000, 1_024, 2_000_000)
  const minimumVersion = boundedInteger(request, "minimumVersion", 0, 1, Number.MAX_SAFE_INTEGER)
  if (!documentId?.success || !profile || offset === null || limit === null || maxBytes === null || minimumVersion === null) {
    return responseError(request, 400, "INVALID_REQUEST", "Invalid document read query")
  }

  try {
    const target = { kind: "cloud" as const, profile, documentId: documentId.data }
    const repository = createCloudDocumentRepository(env, sessionUser.user.id, sessionUser.actor)
    if (minimumVersion > 0) {
      const minimum = await repository.read(target, { minimumServerVersion: minimumVersion })
      if (minimum.kind === "version-not-visible") {
        return noStore(json({
          error: "The requested document version is not visible yet",
          code: "VERSION_NOT_YET_VISIBLE",
          minimumVersion,
          ...(minimum.actualVersion === undefined ? {} : { actualVersion: minimum.actualVersion }),
        }, 425, { ...getCorsHeaders(request.headers.get("Origin")), "Retry-After": "1" }))
      }
    }
    const result = await createBoundedDocumentReader(repository).read({ target, offset, limit, maxBytes })
    return noStore(json(BOUNDED_DOCUMENT_READ_RESULT_SCHEMA.parse(result), 200, getCorsHeaders(request.headers.get("Origin"))))
  } catch (error) {
    logger.error("Agent document read failed", { userId: sessionUser.user.id, documentId: documentId.data, error })
    const candidate = error && typeof error === "object" ? error as { code?: unknown; message?: unknown } : null
    if (candidate?.code === "TARGET_NOT_FOUND") return responseError(request, 404, "TARGET_NOT_FOUND", "Document not found")
    if (candidate?.code === "VERSION_NOT_YET_VISIBLE") return responseError(request, 425, "VERSION_NOT_YET_VISIBLE", "The requested document version is not visible yet")
    if (candidate?.code === "INVALID_INPUT" || candidate?.code === "STALE_REVISION") {
      return responseError(request, 400, String(candidate.code), typeof candidate.message === "string" ? candidate.message : "Invalid document read")
    }
    return responseError(request, 503, "STORAGE_UNAVAILABLE", "Document is temporarily unavailable")
  }
}

export async function handleAgentDocumentOperations(
  request: Request,
  env: CloudDocumentEnv,
  rawDocumentId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  if (!sessionUser) return responseError(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  const decodedId = rawDocumentId ? decodePathSegment(rawDocumentId) : null
  const documentId = decodedId ? DOCUMENT_ID_SCHEMA.safeParse(decodedId) : null
  if (!documentId?.success) return responseError(request, 400, "INVALID_DOCUMENT_ID", "Invalid document id")
  const parsedBody = await parseJsonBody(request, z.unknown(), MAX_OPERATION_BODY_BYTES, getCorsHeaders(request.headers.get("Origin")))
  if (!parsedBody.ok) return noStore(parsedBody.response)

  const envelope = OPERATION_ENVELOPE_SCHEMA.safeParse(parsedBody.data)
  if (envelope.success && (envelope.data.target.kind !== "cloud" || envelope.data.target.profile !== "personal"
    || envelope.data.target.documentId !== documentId.data)) {
    const result = operationFailure("WRONG_TARGET", "The operation target does not match this document endpoint.", envelope.data.operationId, envelope.data.target)
    return noStore(json(result, 200, getCorsHeaders(request.headers.get("Origin"))))
  }

  try {
    // With live rooms deployed, every cloud write goes through the document's room, its single writer.
    const roomResult = await applyThroughRoom(env as CloudDocumentEnv & LiveEnv, sessionUser.user.id, documentId.data, parsedBody.data, actorFor(sessionUser))
    const repository = createCloudDocumentRepository(env, sessionUser.user.id, sessionUser.actor)
    const result = roomResult ?? await createDocumentOperationService({ repository, expandOperations: markdownOperationExpander, checkDocument: documentChecker }).apply(parsedBody.data, actorFor(sessionUser))
    return noStore(json(OPERATION_RESULT_SCHEMA.parse(result), 200, getCorsHeaders(request.headers.get("Origin"))))
  } catch (error) {
    logger.error("Agent document operation failed", { userId: sessionUser.user.id, documentId: documentId.data, error })
    const result = operationFailure("STORAGE_UNAVAILABLE", "The document operation could not be completed safely.")
    return noStore(json(result, 200, getCorsHeaders(request.headers.get("Origin"))))
  }
}

export async function handleAgentOperationReceipt(
  request: Request,
  env: CloudDocumentEnv,
  rawOperationId: string | undefined,
  sessionUser: SessionUser | null,
): Promise<Response> {
  if (!sessionUser) return responseError(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  const decodedId = rawOperationId ? decodePathSegment(rawOperationId) : null
  const operationId = decodedId ? OPERATION_ID_SCHEMA.safeParse(decodedId) : null
  const url = new URL(request.url)
  const documentId = DOCUMENT_ID_SCHEMA.safeParse(url.searchParams.get("documentId"))
  const profile = PROFILE_SCHEMA.safeParse(url.searchParams.get("profile"))
  if (!operationId?.success || !documentId.success || !profile.success) {
    return responseError(request, 400, "INVALID_REQUEST", "A valid operation id, document id, and profile are required")
  }
  try {
    const target = { kind: "cloud" as const, profile: profile.data, documentId: documentId.data }
    const repository = createCloudDocumentRepository(env, sessionUser.user.id, sessionUser.actor)
    const receipt = await repository
      .findMutationReceipt(target, operationId.data)
    if (receipt) {
      return noStore(json({
        operationId: receipt.operationId,
        requestHash: receipt.requestHash,
        recordedAt: receipt.recordedAt,
        result: OPERATION_RESULT_SCHEMA.parse(receipt.result),
      }, 200, getCorsHeaders(request.headers.get("Origin"))))
    }

    const lifecycle = await env.DB.prepare(`SELECT request_hash, result_json, created_at
      FROM document_lifecycle_receipts WHERE user_id = ? AND resource_id = ? AND operation_id = ?`)
      .bind(sessionUser.user.id, documentId.data, operationId.data)
      .first<{ request_hash: string; result_json: string; created_at: number }>()
    if (!lifecycle) return responseError(request, 404, "RECEIPT_NOT_FOUND", "Operation receipt not found")
    let rawResult: unknown
    try {
      rawResult = JSON.parse(lifecycle.result_json)
    } catch {
      return responseError(request, 503, "RECEIPT_INVALID", "Operation receipt is temporarily unavailable")
    }
    const parsedResult = OPERATION_RESULT_SCHEMA.safeParse(rawResult)
    if (!parsedResult.success || !parsedResult.data.ok || parsedResult.data.operationId !== operationId.data) {
      return responseError(request, 503, "RECEIPT_INVALID", "Operation receipt is temporarily unavailable")
    }
    return noStore(json({
      operationId: operationId.data,
      requestHash: lifecycle.request_hash,
      recordedAt: new Date(lifecycle.created_at).toISOString(),
      result: parsedResult.data,
    }, 200, getCorsHeaders(request.headers.get("Origin"))))
  } catch {
    return responseError(request, 503, "STORAGE_UNAVAILABLE", "Operation receipt is temporarily unavailable")
  }
}
