import { z } from "zod"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA, validateTargetRevisionPair } from "@underleaf/contracts/agent/targets"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import type {
  DocumentLifecyclePort,
  DocumentListResult,
  OperationActor,
  OperationSuccessResult,
} from "../ports/documents"
import type { DocumentTarget, RevisionExpectation } from "@underleaf/contracts/agent/targets"
import { ApplicationServiceError, normalizeAdapterError } from "./errors"

const COLLECTION_TARGET_SCHEMA = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cloud"), profile: z.string().trim().min(1).max(64) }).strict(),
  z.object({ kind: z.literal("local"), rootPath: z.string().trim().min(1).max(4096).refine((path) => !path.includes("\0")) }).strict(),
])
const ACTOR_SCHEMA = z.object({
  source: z.enum(["website", "cli", "mcp", "internal"]),
  principalId: z.string().max(256).optional(),
  grantId: z.string().max(256).optional(),
}).strict()
const OPERATION_ID_SCHEMA = z.string().trim().min(1).max(128)
const LIST_SCHEMA = z.object({
  scope: COLLECTION_TARGET_SCHEMA,
  query: z.string().trim().max(200).optional(),
  cursor: z.string().max(1024).optional(),
  limit: z.number().int().min(1).max(100).default(20),
  includeTrashed: z.boolean().default(false),
}).strict()
const CREATE_BASE = z.object({
  scope: COLLECTION_TARGET_SCHEMA,
  operationId: OPERATION_ID_SCHEMA,
  /** Local only: the file name inside rootPath (".underleaf" is added when missing). */
  fileName: z.string().trim().min(1).max(200).regex(/^[^/\\\0]+$/, "fileName must not contain path separators").optional(),
}).strict()
const CREATE_SCHEMA = z.union([
  CREATE_BASE.extend({ document: UNDERLEAF_DOCUMENT_SCHEMA }).strict(),
  CREATE_BASE.extend({ title: z.string().max(DOCUMENT_POLICY.maxTitleCharacters) }).strict(),
])
const RENAME_SCHEMA = z.object({
  target: DOCUMENT_TARGET_SCHEMA,
  title: z.string().max(DOCUMENT_POLICY.maxTitleCharacters),
  expectedRevision: REVISION_EXPECTATION_SCHEMA,
  operationId: OPERATION_ID_SCHEMA,
}).strict()
const DUPLICATE_SCHEMA = z.object({
  target: DOCUMENT_TARGET_SCHEMA,
  expectedRevision: REVISION_EXPECTATION_SCHEMA,
  operationId: OPERATION_ID_SCHEMA,
}).strict()
const STAR_SCHEMA = z.object({
  target: DOCUMENT_TARGET_SCHEMA,
  expectedRevision: REVISION_EXPECTATION_SCHEMA,
  operationId: OPERATION_ID_SCHEMA,
  starred: z.boolean(),
}).strict()
const TARGET_MUTATION_SCHEMA = z.object({
  target: DOCUMENT_TARGET_SCHEMA,
  expectedRevision: REVISION_EXPECTATION_SCHEMA,
  operationId: OPERATION_ID_SCHEMA,
}).strict()

export interface DocumentLifecycleService {
  list(request: unknown, actor: OperationActor, signal?: AbortSignal): Promise<DocumentListResult>
  create(request: unknown, actor: OperationActor, signal?: AbortSignal): Promise<{ target: DocumentTarget; revision: string; serverVersion?: number }>
  rename(request: unknown, actor: OperationActor, signal?: AbortSignal): Promise<OperationSuccessResult>
  duplicate(request: unknown, actor: OperationActor, signal?: AbortSignal): Promise<{ target: DocumentTarget; revision: string; serverVersion?: number }>
  setStarred(request: unknown, actor: OperationActor, signal?: AbortSignal): Promise<OperationSuccessResult>
  trash(request: unknown, actor: OperationActor, signal?: AbortSignal): Promise<OperationSuccessResult>
  restore(request: unknown, actor: OperationActor, signal?: AbortSignal): Promise<OperationSuccessResult>
  delete(request: unknown, actor: OperationActor, signal?: AbortSignal): Promise<OperationSuccessResult>
}

function parseRequest<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new ApplicationServiceError("INVALID_INPUT", `${label}: ${parsed.error.issues[0]?.message ?? "invalid request"}`)
  return parsed.data
}

function parseActor(actor: OperationActor): OperationActor {
  return parseRequest(ACTOR_SCHEMA, actor, "actor")
}

function validateExpectation(target: DocumentTarget, expected: RevisionExpectation): void {
  const issue = validateTargetRevisionPair(target, expected)
  if (issue) throw new ApplicationServiceError("INVALID_INPUT", issue)
}

function callPort<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(new ApplicationServiceError("CANCELLED", "The operation was cancelled before it started."))
  return Promise.resolve().then(work).catch((error: unknown) => {
    if (signal?.aborted) throw new ApplicationServiceError("CANCELLED", "The operation was cancelled while it was running.")
    throw normalizeAdapterError(error)
  })
}

/** Validated lifecycle use cases over the selected cloud/local repository port. */
export function createDocumentLifecycleService(port: DocumentLifecyclePort): DocumentLifecycleService {
  return {
    async list(rawRequest, rawActor, signal) {
      const request = parseRequest(LIST_SCHEMA, rawRequest, "list request")
      const actor = parseActor(rawActor)
      const normalized = {
        ...request,
        ...(request.query === undefined ? {} : { query: request.query.trim() }),
      }
      return callPort(() => port.list(normalized, actor, signal), signal)
    },
    async create(rawRequest, rawActor, signal) {
      const request = parseRequest(CREATE_SCHEMA, rawRequest, "create request")
      const actor = parseActor(rawActor)
      return callPort(() => port.create({ ...request, actor }, signal), signal)
    },
    async rename(rawRequest, rawActor, signal) {
      const request = parseRequest(RENAME_SCHEMA, rawRequest, "rename request")
      const actor = parseActor(rawActor)
      validateExpectation(request.target, request.expectedRevision)
      return callPort(() => port.rename({ ...request, actor }, signal), signal)
    },
    async duplicate(rawRequest, rawActor, signal) {
      const request = parseRequest(DUPLICATE_SCHEMA, rawRequest, "duplicate request")
      const actor = parseActor(rawActor)
      validateExpectation(request.target, request.expectedRevision)
      return callPort(() => port.duplicate({ ...request, actor }, signal), signal)
    },
    async setStarred(rawRequest, rawActor, signal) {
      const request = parseRequest(STAR_SCHEMA, rawRequest, "star request")
      const actor = parseActor(rawActor)
      validateExpectation(request.target, request.expectedRevision)
      return callPort(() => port.setStarred({ ...request, actor }, signal), signal)
    },
    async trash(rawRequest, rawActor, signal) {
      const request = parseRequest(TARGET_MUTATION_SCHEMA, rawRequest, "trash request")
      const actor = parseActor(rawActor)
      validateExpectation(request.target, request.expectedRevision)
      return callPort(() => port.trash({ ...request, actor }, signal), signal)
    },
    async restore(rawRequest, rawActor, signal) {
      const request = parseRequest(TARGET_MUTATION_SCHEMA, rawRequest, "restore request")
      const actor = parseActor(rawActor)
      validateExpectation(request.target, request.expectedRevision)
      return callPort(() => port.restore({ ...request, actor }, signal), signal)
    },
    async delete(rawRequest, rawActor, signal) {
      const request = parseRequest(TARGET_MUTATION_SCHEMA, rawRequest, "delete request")
      const actor = parseActor(rawActor)
      validateExpectation(request.target, request.expectedRevision)
      return callPort(() => port.delete({ ...request, actor }, signal), signal)
    },
  }
}
