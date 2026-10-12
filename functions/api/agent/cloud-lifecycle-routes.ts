import { createDocumentLifecycleService } from "@underleaf/application-core/lifecycle"
import { ApplicationServiceError } from "@underleaf/application-core/errors"
import type { OperationActor } from "@underleaf/application-core/documents"
import { OPERATION_RESULT_SCHEMA, type OperationResult } from "@underleaf/contracts/agent/results"
import { DOCUMENT_TARGET_SCHEMA, type DocumentTarget } from "@underleaf/contracts/agent/targets"
import { z } from "zod"
import { createCloudDocumentLifecyclePort, type CloudDocumentLifecycleEnv } from "./cloud-lifecycle"
import type { AgentActor } from "../auth/agent-service"
import type { User } from "../utils/auth"
import type { Logger } from "../utils/logger"
import { decodePathSegment, parseJsonBody } from "../utils/request"
import { getCorsHeaders, json, problem } from "../utils/response"

type SessionUser = { user: User; actor?: AgentActor }
type CloudTarget = Extract<DocumentTarget, { kind: "cloud" }>
type SuccessResult = Extract<OperationResult, { ok: true }>

const OPERATION_ID_SCHEMA = z.string().trim().min(1).max(128)
const DOCUMENT_ID_SCHEMA = z.string().trim().min(1).max(500)
const MAX_LIFECYCLE_BODY_BYTES = 2_000_000
const EMPTY_CHANGES = { inserted: [], updated: [], removed: [] } as const

function noStore(response: Response): Response {
  response.headers.set("Cache-Control", "no-store")
  response.headers.set("Pragma", "no-cache")
  return response
}

function errorResponse(request: Request, status: number, code: string, message: string): Response {
  return noStore(problem(message, status, code, getCorsHeaders(request.headers.get("Origin"))))
}

function actorFor(sessionUser: SessionUser): OperationActor {
  if (sessionUser.actor?.type === "agent") {
    return {
      source: "cli",
      principalId: sessionUser.user.id,
      ...(sessionUser.actor.grantId ? { grantId: sessionUser.actor.grantId } : {}),
    }
  }
  return { source: "website", principalId: sessionUser.user.id }
}

function readOperationId(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const parsed = OPERATION_ID_SCHEMA.safeParse((value as Record<string, unknown>).operationId)
  return parsed.success ? parsed.data : undefined
}

function readCloudTarget(value: unknown): CloudTarget | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const parsed = DOCUMENT_TARGET_SCHEMA.safeParse((value as Record<string, unknown>).target)
  return parsed.success && parsed.data.kind === "cloud" ? parsed.data : undefined
}

function errorResult(
  error: ApplicationServiceError,
  operationId?: string,
  target?: CloudTarget,
): OperationResult {
  return OPERATION_RESULT_SCHEMA.parse({
    apiVersion: 1,
    ok: false,
    ...(operationId ? { operationId } : {}),
    ...(target ? { target } : {}),
    error: {
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      ...(error.recoveryAction ? { recoveryAction: error.recoveryAction } : {}),
      ...(error.details ? { details: error.details } : {}),
    },
  })
}

function successResult(
  operationId: string,
  value: { target: DocumentTarget; revision: string; serverVersion?: number },
): SuccessResult {
  return OPERATION_RESULT_SCHEMA.parse({
    apiVersion: 1,
    ok: true,
    operationId,
    target: value.target,
    applied: true,
    persisted: true,
    writeKnown: true,
    revision: value.revision,
    ...(value.serverVersion === undefined ? {} : { serverVersion: value.serverVersion }),
    changes: EMPTY_CHANGES,
    diagnostics: [],
  }) as SuccessResult
}

async function parseBody(request: Request): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  const parsed = await parseJsonBody(request, z.unknown(), MAX_LIFECYCLE_BODY_BYTES,
    getCorsHeaders(request.headers.get("Origin")))
  return parsed.ok ? parsed : { ok: false, response: noStore(parsed.response) }
}

async function invoke(
  request: Request,
  env: CloudDocumentLifecycleEnv,
  sessionUser: SessionUser | null,
  logger: Logger,
  rawBody: unknown,
  method: (service: ReturnType<typeof createDocumentLifecycleService>, actor: OperationActor) => Promise<SuccessResult | { target: DocumentTarget; revision: string; serverVersion?: number }>,
): Promise<Response> {
  if (!sessionUser) return errorResponse(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  const operationId = readOperationId(rawBody)
  const target = readCloudTarget(rawBody)
  try {
    const service = createDocumentLifecycleService(createCloudDocumentLifecyclePort(env, sessionUser.user.id))
    const value = await method(service, actorFor(sessionUser))
    if ("ok" in value) {
      return noStore(json(OPERATION_RESULT_SCHEMA.parse(value), 200, getCorsHeaders(request.headers.get("Origin"))))
    }
    if (!operationId) throw new ApplicationServiceError("INVALID_INPUT", "A valid operation id is required.")
    const result = successResult(operationId, value)
    return noStore(json(result, 200, getCorsHeaders(request.headers.get("Origin"))))
  } catch (cause) {
    if (cause instanceof ApplicationServiceError) {
      return noStore(json(errorResult(cause, operationId, target), 200, getCorsHeaders(request.headers.get("Origin"))))
    }
    logger.error("Agent document lifecycle operation failed", {
      userId: sessionUser.user.id,
      operationId,
      error: cause,
    })
    const failure = new ApplicationServiceError("STORAGE_UNAVAILABLE", "The document operation could not be completed safely.", true)
    return noStore(json(errorResult(failure, operationId, target), 200, getCorsHeaders(request.headers.get("Origin"))))
  }
}

export async function handleAgentDocumentCreate(
  request: Request,
  env: CloudDocumentLifecycleEnv,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  if (!sessionUser) return errorResponse(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  const body = await parseBody(request)
  if (!body.ok) return body.response
  const operationId = readOperationId(body.data)
  try {
    const service = createDocumentLifecycleService(createCloudDocumentLifecyclePort(env, sessionUser.user.id))
    const created = await service.create(body.data, actorFor(sessionUser))
    if (created.target.kind !== "cloud" || !operationId) {
      throw new ApplicationServiceError("WRONG_TARGET", "Document creation requires a cloud target and valid operation id.")
    }
    return noStore(json(successResult(operationId, created), 200, getCorsHeaders(request.headers.get("Origin"))))
  } catch (cause) {
    if (cause instanceof ApplicationServiceError) {
      return noStore(json(errorResult(cause, operationId), 200, getCorsHeaders(request.headers.get("Origin"))))
    }
    logger.error("Agent document creation failed", { userId: sessionUser.user.id, operationId, error: cause })
    const failure = new ApplicationServiceError("STORAGE_UNAVAILABLE", "The document could not be created safely.", true)
    return noStore(json(errorResult(failure, operationId), 200, getCorsHeaders(request.headers.get("Origin"))))
  }
}

export async function handleAgentDocumentLifecycleAction(
  request: Request,
  env: CloudDocumentLifecycleEnv,
  rawDocumentId: string | undefined,
  action: "rename" | "duplicate" | "star" | "trash" | "restore",
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  if (!sessionUser) return errorResponse(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  const decoded = rawDocumentId ? decodePathSegment(rawDocumentId) : null
  const id = decoded ? DOCUMENT_ID_SCHEMA.safeParse(decoded) : null
  if (!id?.success) return errorResponse(request, 400, "INVALID_DOCUMENT_ID", "Invalid document id")
  const body = await parseBody(request)
  if (!body.ok) return body.response
  const target = readCloudTarget(body.data)
  if (target && target.documentId !== id.data) {
    const operationId = readOperationId(body.data)
    const failure = new ApplicationServiceError("WRONG_TARGET", "The operation target does not match this document endpoint.")
    return noStore(json(errorResult(failure, operationId, target), 200, getCorsHeaders(request.headers.get("Origin"))))
  }
  return invoke(request, env, sessionUser, logger, body.data, (service, actor) => {
    switch (action) {
      case "rename": return service.rename(body.data, actor)
      case "duplicate": return service.duplicate(body.data, actor)
      case "star": return service.setStarred(body.data, actor)
      case "trash": return service.trash(body.data, actor)
      case "restore": return service.restore(body.data, actor)
    }
  })
}

export async function handleAgentDocumentDelete(
  request: Request,
  env: CloudDocumentLifecycleEnv,
  rawDocumentId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  if (!sessionUser) return errorResponse(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  const decoded = rawDocumentId ? decodePathSegment(rawDocumentId) : null
  const id = decoded ? DOCUMENT_ID_SCHEMA.safeParse(decoded) : null
  if (!id?.success) return errorResponse(request, 400, "INVALID_DOCUMENT_ID", "Invalid document id")
  const body = await parseBody(request)
  if (!body.ok) return body.response
  const target = readCloudTarget(body.data)
  if (target && target.documentId !== id.data) {
    const failure = new ApplicationServiceError("WRONG_TARGET", "The operation target does not match this document endpoint.")
    return noStore(json(errorResult(failure, readOperationId(body.data), target), 200, getCorsHeaders(request.headers.get("Origin"))))
  }
  return invoke(request, env, sessionUser, logger, body.data, (service, actor) => service.delete(body.data, actor))
}
