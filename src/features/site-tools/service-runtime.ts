import { DOCUMENT_TOOL_DEFINITIONS } from "./definitions"
import {
  canonicalJson,
  DocumentToolError,
  hasOnlyKeys,
  isRecord,
} from "./service-utils"
import type {
  DocumentToolName,
  DocumentToolServiceOptions,
  ToolServiceError,
  ToolServiceResult,
} from "./types"

export interface BatchEnvelope {
  documentId: string
  expectedRevision: string
  operationId: string
  operations: Array<{ name: string; args: Record<string, unknown> }>
}

export interface ActiveToolCall {
  controller: AbortController
  activityId: string
  toolName: DocumentToolName
  startedAt: number
}

export const DEFAULT_OPTIONS: Required<DocumentToolServiceOptions> = {
  maxOperations: 40,
  maxBatchBytes: 1_000_000,
  maxCachedOperations: 50,
  saveTimeoutMs: 30_000,
  compileTimeoutMs: 120_000,
  readNodeLimit: 20,
  readByteLimit: 64_000,
}

const OPERATION_ARGUMENT_KEYS: Record<string, readonly string[]> = {
  insertNodes: ["nodes", "beforeId", "afterId"],
  replaceNode: ["nodeId", "node"],
  removeNodes: ["nodeIds"],
  moveNodes: ["nodeIds", "beforeId", "afterId"],
  setTitle: ["title"],
  setPublishing: ["publishing"],
  setVariables: ["variables"],
}
const OPERATION_NAMES = new Set(Object.keys(OPERATION_ARGUMENT_KEYS))

export function successResult(toolName: DocumentToolName, values: Partial<ToolServiceResult> = {}): ToolServiceResult {
  return { success: true, toolName, ...values }
}

export function failureResult(toolName: DocumentToolName, code: string, message: string, values: Partial<ToolServiceResult> = {}): ToolServiceResult {
  const error: ToolServiceError = { code: code.slice(0, 100), message: message.slice(0, 1_000) }
  return { success: false, toolName, error, ...values }
}

export function serviceError(error: unknown): ToolServiceError {
  if (error instanceof DocumentToolError) return { code: error.code.slice(0, 100), message: error.message.slice(0, 1_000) }
  return { code: "TOOL_FAILED", message: (error instanceof Error ? error.message : "The document tool failed").slice(0, 1_000) }
}

export function boundedDiagnostics(diagnostics: readonly string[]): string[] {
  const bounded = diagnostics.slice(0, 20).map((message) => message.slice(0, 1_000))
  if (diagnostics.length > bounded.length) bounded.push("Additional diagnostics were omitted")
  return bounded
}

export function validToolName(name: string): name is DocumentToolName {
  return DOCUMENT_TOOL_DEFINITIONS.some((definition) => definition.name === name)
}

export function validateEmptyArgs(name: DocumentToolName, value: unknown): void {
  if (value === undefined) return
  if (!isRecord(value) || Object.keys(value).length > 0) {
    throw new DocumentToolError("INVALID_ARGUMENTS", `${name} does not accept arguments`)
  }
}

export function validateReadArgs(value: unknown): Record<string, unknown> {
  if (value === undefined) return {}
  if (!isRecord(value) || !hasOnlyKeys(value, ["ids", "offset", "limit"])) {
    throw new DocumentToolError("INVALID_ARGUMENTS", "readDocument accepts only ids, offset, and limit")
  }
  if (value.ids !== undefined && (!Array.isArray(value.ids) || value.ids.length > 20 || !value.ids.every((id) => typeof id === "string" && id.length > 0 && id.length <= 500))) {
    throw new DocumentToolError("INVALID_ARGUMENTS", "ids must contain at most 20 non-empty strings")
  }
  if (value.offset !== undefined && (!Number.isInteger(value.offset) || (value.offset as number) < 0 || (value.offset as number) > 10_000)) {
    throw new DocumentToolError("INVALID_ARGUMENTS", "offset must be an integer from 0 to 10000")
  }
  if (value.limit !== undefined && (!Number.isInteger(value.limit) || (value.limit as number) < 1 || (value.limit as number) > 20)) {
    throw new DocumentToolError("INVALID_ARGUMENTS", "limit must be an integer from 1 to 20")
  }
  if (Array.isArray(value.ids) && new Set(value.ids).size !== value.ids.length) {
    throw new DocumentToolError("INVALID_ARGUMENTS", "ids must be unique")
  }
  return value
}

export function parseBatchEnvelope(
  value: unknown,
  options: Required<DocumentToolServiceOptions>,
): { envelope: BatchEnvelope; fingerprint: string } {
  if (!isRecord(value) || !hasOnlyKeys(value, ["documentId", "expectedRevision", "operationId", "operations"])) {
    throw new DocumentToolError("INVALID_ARGUMENTS", "applyDocumentChanges requires documentId, expectedRevision, operationId, and operations")
  }
  if (typeof value.documentId !== "string" || !value.documentId || value.documentId.length > 500) {
    throw new DocumentToolError("INVALID_ARGUMENTS", "documentId must be a non-empty string")
  }
  if (typeof value.expectedRevision !== "string" || !value.expectedRevision || value.expectedRevision.length > 1_000) {
    throw new DocumentToolError("INVALID_ARGUMENTS", "expectedRevision must be a non-empty string")
  }
  if (typeof value.operationId !== "string" || !value.operationId || value.operationId.length > 128) {
    throw new DocumentToolError("INVALID_ARGUMENTS", "operationId must be a non-empty string of at most 128 characters")
  }
  if (!Array.isArray(value.operations) || value.operations.length === 0 || value.operations.length > options.maxOperations) {
    throw new DocumentToolError("INVALID_ARGUMENTS", `operations must contain between 1 and ${options.maxOperations} items`)
  }
  const serialized = canonicalJson(value, { strict: true, maxNodes: 100_000 })
  const bytes = new TextEncoder().encode(serialized).byteLength
  if (bytes > options.maxBatchBytes) throw new DocumentToolError("BATCH_TOO_LARGE", `The operation batch exceeds ${options.maxBatchBytes} bytes`)
  const operations = value.operations.map((item, index) => {
    if (!isRecord(item) || !hasOnlyKeys(item, ["name", "args"]) || typeof item.name !== "string" || !isRecord(item.args)) {
      throw new DocumentToolError("INVALID_BATCH", `Operation ${index + 1} must contain only a name and args object`)
    }
    if (!OPERATION_NAMES.has(item.name)) throw new DocumentToolError("INVALID_BATCH", `Unsupported live document operation: ${item.name}`)
    if (!hasOnlyKeys(item.args, OPERATION_ARGUMENT_KEYS[item.name])) {
      throw new DocumentToolError("INVALID_BATCH", `Operation ${index + 1} contains unsupported arguments`)
    }
    if (item.name === "insertNodes" && (!Array.isArray(item.args.nodes) || item.args.nodes.length === 0 || item.args.nodes.length > 100)) {
      throw new DocumentToolError("INVALID_BATCH", `Operation ${index + 1} nodes must contain between 1 and 100 items`)
    }
    if ((item.name === "removeNodes" || item.name === "moveNodes") && (!Array.isArray(item.args.nodeIds) || item.args.nodeIds.length === 0 || item.args.nodeIds.length > 100)) {
      throw new DocumentToolError("INVALID_BATCH", `Operation ${index + 1} nodeIds must contain between 1 and 100 items`)
    }
    if (item.name === "setVariables" && (!Array.isArray(item.args.variables) || item.args.variables.length > 200)) {
      throw new DocumentToolError("INVALID_BATCH", `Operation ${index + 1} variables must contain at most 200 items`)
    }
    return { name: item.name, args: item.args }
  })
  return {
    envelope: {
      documentId: value.documentId,
      expectedRevision: value.expectedRevision,
      operationId: value.operationId,
      operations,
    },
    fingerprint: serialized,
  }
}

export function withAbort<T>(promise: Promise<T>, active: ActiveToolCall, timeoutMs: number, timeoutCode: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timedOut = false
    const cleanup = () => {
      clearTimeout(timer)
      active.controller.signal.removeEventListener("abort", onAbort)
    }
    const onAbort = () => {
      cleanup()
      reject(timedOut
        ? new DocumentToolError(timeoutCode, `Operation exceeded ${timeoutMs} ms`)
        : new DocumentToolError("CANCELLED", "Operation was cancelled"))
    }
    const timer = setTimeout(() => {
      timedOut = true
      active.controller.abort()
      cleanup()
      reject(new DocumentToolError(timeoutCode, `Operation exceeded ${timeoutMs} ms`))
    }, timeoutMs)
    // Always observe the supplied promise, even when it was already aborted;
    // a late rejection from the underlying save/compiler must not escape.
    promise.then((value) => { cleanup(); resolve(value) }, (error: unknown) => { cleanup(); reject(error) })
    if (active.controller.signal.aborted) {
      cleanup()
      reject(new DocumentToolError("CANCELLED", "Operation was cancelled"))
      return
    }
    active.controller.signal.addEventListener("abort", onAbort, { once: true })
  })
}
