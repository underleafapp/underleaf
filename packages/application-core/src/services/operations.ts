import { z } from "zod"
import {
  AGENT_API_VERSION,
  OPERATION_ENVELOPE_SCHEMA,
  type OperationEnvelope,
} from "@underleaf/contracts/agent/operations"
import {
  OPERATION_RESULT_SCHEMA,
  type AgentErrorCode,
  type ChangeSet,
  type Diagnostic,
  type OperationResult,
} from "@underleaf/contracts/agent/results"
import type { DocumentTarget, RevisionExpectation } from "@underleaf/contracts/agent/targets"
import { applyNativeDocumentOperations } from "@underleaf/document-core/operations"
import { canonicalJson, documentRevision, digest } from "@underleaf/document-core/digest"
import { rebaseBatch } from "./rebase"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { referenceIssues } from "@underleaf/document-core/references"
import { AGENT_AUTHORING_OPERATIONS, enforceAgentDesignPolicy, type DesignDiagnostic } from "@underleaf/document-core/design-policy"
import type { NativeDocumentState, NativeOperationDiagnostic } from "@underleaf/document-core/operations"
import type {
  DocumentRepository,
  OperationActor,
  OperationSuccessResult,
  RepositoryDocument,
} from "../ports/documents"
import type { DocumentChecker } from "../ports/check"
import type { OperationExpander } from "../ports/markdown"
import { MARKDOWN_OPERATION_NAMES } from "../ports/markdown"
import { normalizeAdapterError } from "./errors"
import { summarizeChange } from "./change-summary"

const OPERATION_ACTOR_SCHEMA = z.object({
  source: z.enum(["website", "cli", "mcp", "internal"]),
  principalId: z.string().max(256).optional(),
  grantId: z.string().max(256).optional(),
}).strict()

export interface DocumentOperationServiceOptions {
  repository: DocumentRepository
  /**
   * Expands Markdown operations into native ones before the pure engine runs.
   * The receipt and idempotency hash are always of the original request.
   */
  expandOperations?: OperationExpander
  /**
   * Compile-free document check whose diagnostics ride along with every write.
   * Without it, writes report only reference and citation problems.
   */
  checkDocument?: DocumentChecker
  now?: () => string
}

export interface DocumentOperationService {
  apply(envelope: unknown, actor: OperationActor, signal?: AbortSignal): Promise<OperationResult>
}

function failure(
  code: AgentErrorCode,
  message: string,
  extras: { operationId?: string; target?: DocumentTarget; retryable?: boolean; recoveryAction?: string; traceId?: string; details?: Record<string, unknown> } = {},
): OperationResult {
  return {
    apiVersion: AGENT_API_VERSION,
    ok: false,
    ...(extras.operationId ? { operationId: extras.operationId } : {}),
    ...(extras.target ? { target: extras.target } : {}),
    error: {
      code,
      message,
      retryable: extras.retryable ?? false,
      ...(extras.recoveryAction ? { recoveryAction: extras.recoveryAction } : {}),
      ...(extras.traceId ? { traceId: extras.traceId } : {}),
      ...(extras.details ? { details: extras.details } : {}),
    },
  }
}

function sameTarget(left: DocumentTarget, right: DocumentTarget): boolean {
  return canonicalJson(left) === canonicalJson(right)
}

function nativeState(document: RepositoryDocument["document"]): NativeDocumentState {
  return {
    content: document.content,
    title: document.title,
    publishing: document.publishing,
    variables: document.variables,
  }
}

function expectedRevisionMatches(expected: RevisionExpectation, current: RepositoryDocument): boolean {
  if (current.revision !== expected.revision && expected.revision !== undefined) return false
  // A local file is also matched by its document revision, passed as revision or, commonly, in
  // the fileDigest field: the content is identical, and the commit re-checks the digest it read.
  return current.fileDigest === expected.fileDigest || current.revision === (expected.fileDigest ?? expected.revision)
}

/** The expectation to hand back so an agent can retry or continue without another read. */
export function nextExpectation(current: { revision: string; fileDigest?: string }): RevisionExpectation {
  return current.fileDigest ? { fileDigest: current.fileDigest } : { revision: current.revision }
}

function collectElements(value: unknown, result = new Map<string, string>()): Map<string, string> {
  const stack = [value]
  while (stack.length) {
    const current = stack.pop()
    if (Array.isArray(current)) {
      for (let index = current.length - 1; index >= 0; index -= 1) {
        const child = current[index]
        if (child !== undefined) stack.push(child)
      }
      continue
    }
    if (!current || typeof current !== "object") continue
    const node = current as Record<string, unknown>
    if (typeof node.id === "string") {
      const ownState = Object.fromEntries(Object.entries(node).filter(([key]) => key !== "children"))
      if (Array.isArray(node.children)) {
        ownState.children = node.children.map((child) => {
          if (!child || typeof child !== "object" || Array.isArray(child)) return child
          const childNode = child as Record<string, unknown>
          return typeof childNode.id === "string"
            ? { id: childNode.id, ...(typeof childNode.type === "string" ? { type: childNode.type } : {}) }
            : child
        })
      }
      result.set(node.id, canonicalJson(ownState))
    }
    if (Array.isArray(node.children)) {
      for (let index = node.children.length - 1; index >= 0; index -= 1) {
        const child = node.children[index]
        if (child !== undefined) stack.push(child)
      }
    }
  }
  return result
}

export function deriveDocumentChanges(before: NativeDocumentState, after: NativeDocumentState): ChangeSet {
  const oldNodes = collectElements(before.content)
  const nextNodes = collectElements(after.content)
  const inserted: string[] = []
  const updated: string[] = []
  const removed: string[] = []
  for (const [id, value] of nextNodes) {
    const previous = oldNodes.get(id)
    if (previous === undefined) inserted.push(id)
    else if (previous !== value) updated.push(id)
  }
  for (const id of oldNodes.keys()) if (!nextNodes.has(id)) removed.push(id)
  const metadata: NonNullable<ChangeSet["metadata"]> = []
  if (before.title !== after.title) metadata.push("title")
  if (canonicalJson(before.publishing) !== canonicalJson(after.publishing)) metadata.push("publishing")
  if (canonicalJson(before.variables) !== canonicalJson(after.variables)) metadata.push("variables")
  return { inserted, updated, removed, metadata }
}

function stateChanged(before: NativeDocumentState, after: NativeDocumentState): boolean {
  return canonicalJson(before) !== canonicalJson(after)
}

/**
 * Operation diagnostics (such as BibTeX import problems) and broken refs and citations are reported with every write, so an agent
 * learns about them from the edit itself instead of from a render.
 */
async function documentDiagnostics(
  content: unknown,
  publishing: unknown,
  checkDocument: DocumentChecker | undefined,
  operationDiagnostics: readonly NativeOperationDiagnostic[] = [],
): Promise<Diagnostic[]> {
  const fromOperations: Diagnostic[] = operationDiagnostics.slice(0, 500).map((diagnostic) => ({
    code: diagnostic.code,
    severity: diagnostic.severity,
    message: diagnostic.message.slice(0, 2000),
    ...(diagnostic.path ? { path: diagnostic.path } : {}),
  }))
  if (checkDocument) {
    // The check is advisory: a loader or checker failure must not fail the write.
    try {
      const checked = await checkDocument(content, publishing)
      if (Array.isArray(checked)) return [...fromOperations, ...checked.slice(0, 500)]
    } catch {
      // Fall back to the reference-only diagnostics below.
    }
  }
  return [...fromOperations, ...referenceIssues(content).slice(0, 200).map((issue) => ({
    code: issue.code,
    severity: issue.severity,
    message: issue.message,
    ...(issue.blockId ? { path: [issue.blockId] } : {}),
  }))]
}

/** Actor sources that are agents (the CLI and MCP); the website and internal restores are people or the system. */
const AGENT_ACTOR_SOURCES: ReadonlySet<string> = new Set(["cli", "mcp"])

/**
 * Design lint is about what this write touched: report `design-*` findings
 * only for inserted or updated blocks (and document-level ones), so an agent
 * is not charged for every old problem on every write. `check` lists them all.
 */
function writeDiagnostics(diagnostics: Diagnostic[], changes: ChangeSet): Diagnostic[] {
  const touched = new Set([...changes.inserted, ...changes.updated])
  return diagnostics.filter((diagnostic) => {
    if (!diagnostic.code.startsWith("design-")) return true
    const blockId = diagnostic.path?.[0]
    return blockId === undefined ? true : touched.has(String(blockId))
  })
}

function preparedSuccess(
  envelope: OperationEnvelope,
  applied: boolean,
  revision: string,
  changes: ChangeSet,
  diagnostics: Diagnostic[] = [],
): OperationSuccessResult {
  return {
    apiVersion: AGENT_API_VERSION,
    ok: true,
    operationId: envelope.operationId,
    target: envelope.target,
    applied,
    persisted: false,
    writeKnown: false,
    revision,
    changes,
    diagnostics,
  }
}

function parseReceiptResult(
  result: OperationSuccessResult,
  envelope: OperationEnvelope,
  requestHash: string,
): OperationResult {
  const parsed = OPERATION_RESULT_SCHEMA.safeParse(result)
  if (!parsed.success || !parsed.data.ok || parsed.data.operationId !== envelope.operationId || !sameTarget(parsed.data.target, envelope.target)) {
    return failure("COMMIT_UNKNOWN", "The stored operation receipt is malformed or does not match this request.", {
      operationId: envelope.operationId,
      target: envelope.target,
      retryable: true,
      recoveryAction: `Look up operation ${envelope.operationId} before retrying.`,
      details: { requestHash },
    })
  }
  if (!parsed.data.writeKnown) {
    return failure("COMMIT_UNKNOWN", "The operation may have committed, but its write result is not yet known.", {
      operationId: envelope.operationId,
      target: envelope.target,
      retryable: true,
      recoveryAction: `Look up operation ${envelope.operationId} to recover the commit result.`,
    })
  }
  return parsed.data
}

/** Execute native batches against one repository with shared validation and CAS behavior. */
export function createDocumentOperationService(options: DocumentOperationServiceOptions): DocumentOperationService {
  const now = options.now ?? (() => new Date().toISOString())

  async function apply(rawEnvelope: unknown, actor: OperationActor, signal?: AbortSignal): Promise<OperationResult> {
    const parsed = OPERATION_ENVELOPE_SCHEMA.safeParse(rawEnvelope)
    if (!parsed.success) return failure("INVALID_INPUT", parsed.error.issues[0]?.message ?? "Invalid operation envelope")
    const envelope = parsed.data
    const { repository } = options
    const withRequest = (code: AgentErrorCode, message: string, extra: Parameters<typeof failure>[2] = {}) =>
      failure(code, message, { operationId: envelope.operationId, target: envelope.target, ...extra })

    const actorResult = OPERATION_ACTOR_SCHEMA.safeParse(actor)
    if (!actorResult.success) return withRequest("INVALID_INPUT", "The operation actor is invalid.")

    if (signal?.aborted) return withRequest("CANCELLED", "The operation was cancelled before it started.")

    let requestHash: string
    try {
      // Hash the frozen caller envelope before adding timestamps or derived state.
      requestHash = await digest(envelope)
    } catch {
      return withRequest("INTERNAL", "A stable operation request hash could not be generated.")
    }

    let priorReceipt: Awaited<ReturnType<DocumentRepository["findMutationReceipt"]>>
    try {
      priorReceipt = await repository.findMutationReceipt(envelope.target, envelope.operationId, signal)
    } catch (error) {
      if (signal?.aborted) return withRequest("CANCELLED", "The operation was cancelled while checking its receipt.")
      const normalized = normalizeAdapterError(error, "The operation receipt could not be checked safely.")
      return withRequest(normalized.code, normalized.message, {
        retryable: normalized.retryable,
        recoveryAction: normalized.recoveryAction,
        details: normalized.details,
      })
    }
    if (priorReceipt) {
      if (priorReceipt.requestHash !== requestHash) return withRequest("OPERATION_ID_REUSED", "This operationId is already bound to a different request.")
      return parseReceiptResult(priorReceipt.result, envelope, requestHash)
    }

    if (signal?.aborted) return withRequest("CANCELLED", "The operation was cancelled before it could be applied.")

    let read: Awaited<ReturnType<DocumentRepository["read"]>>
    try {
      read = await repository.read(envelope.target, signal)
    } catch (error) {
      if (signal?.aborted) return withRequest("CANCELLED", "The operation was cancelled while reading its target.")
      const normalized = normalizeAdapterError(error, "The document could not be read from its selected target.")
      return withRequest(normalized.code, normalized.message, {
        retryable: normalized.retryable,
        recoveryAction: normalized.recoveryAction,
        details: normalized.details,
      })
    }
    if (read.kind === "not-found") return withRequest("TARGET_NOT_FOUND", "The selected document target does not exist.")

    const current = read.snapshot
    if (!sameTarget(current.target, envelope.target)) {
      return withRequest("WRONG_TARGET", "The repository returned a different document than the explicitly selected target.")
    }
    const validatedDocument = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(current.document)
    if (!validatedDocument.success) return withRequest("DOCUMENT_INVALID", "The selected target does not contain a valid Underleaf V2 document.")
    let actualRevision: string
    try {
      actualRevision = await documentRevision(validatedDocument.data)
    } catch {
      return withRequest("INTERNAL", "The document revision could not be calculated safely.")
    }
    if (actualRevision !== current.revision) {
      return withRequest("DOCUMENT_INVALID", "The repository revision does not match the canonical document contents.", {
        details: { expectedRepositoryRevision: current.revision, calculatedRevision: actualRevision },
      })
    }
    if (!current.writable) return withRequest("BUSY", "The selected document is currently locked for writing.", { retryable: true })
    let rebasedOver = 0
    if (!expectedRevisionMatches(envelope.expectedRevision, current)) {
      // Someone else wrote since the caller's revision. Apply only if provably what the caller meant.
      const stale = (message: string, conflicts?: { blocks: string[]; settings: string[] }) => withRequest("STALE_REVISION", message, {
        recoveryAction: "Read the current document and submit the batch again against its revision.",
        details: { currentRevision: current.revision, expectedRevision: nextExpectation(current), ...(conflicts ? { conflictingBlocks: conflicts.blocks, conflictingSettings: conflicts.settings } : {}) },
      })
      const baseDigest = envelope.expectedRevision.fileDigest
      const base = baseDigest && repository.readRevision ? await repository.readRevision(envelope.target, baseDigest, signal).catch(() => undefined) : undefined
      if (!base) return stale("The document changed since it was read. Read the latest revision and retry with a new operationId.")
      let rebased: Awaited<ReturnType<typeof rebaseBatch>>
      try {
        rebased = await rebaseBatch(nativeState(base), nativeState(validatedDocument.data), envelope.operations, envelope.operationId, options.expandOperations)
      } catch {
        return stale("The document changed since it was read, and the change could not be checked safely. Read it again and retry.")
      }
      if (!rebased.ok) {
        const named = [...rebased.blocks.map((id) => `{#${id}}`), ...rebased.settings].slice(0, 12).join(", ")
        return stale(`The document changed since your revision and nothing was applied. ${rebased.message}${named ? ` Changed: ${named}.` : ""} Read it again and resend the batch.`, rebased)
      }
      rebasedOver = rebased.keptBlocks
    }
    if (signal?.aborted) return withRequest("CANCELLED", "The operation was cancelled before applying changes.")
    // Commit against exactly what was read: for a local file matched by revision, that is its digest.
    const commitExpectation = current.fileDigest ? { fileDigest: current.fileDigest } : envelope.expectedRevision

    const before = nativeState(validatedDocument.data)
    let operations = envelope.operations
    let sourceIndexes: readonly number[] | undefined
    let expansionDiagnostics: NativeOperationDiagnostic[] = []
    if (operations.some((operation) => MARKDOWN_OPERATION_NAMES.has(operation.name))) {
      if (!options.expandOperations) return withRequest("CAPABILITY_UNAVAILABLE", "This runtime cannot convert Markdown operations. Use insertNodes with native content instead.")
      try {
        const expanded = await options.expandOperations(before, operations, envelope.operationId)
        if (!expanded.ok) return withRequest("INVALID_INPUT", expanded.error, { details: { operationIndex: expanded.operationIndex, ...(expanded.failures && expanded.failures.length > 1 ? { failures: expanded.failures } : {}) } })
        operations = expanded.operations
        sourceIndexes = expanded.sourceIndexes
        expansionDiagnostics = expanded.diagnostics
      } catch {
        return withRequest("INTERNAL", "The Markdown could not be converted safely.")
      }
    }
    const staged = applyNativeDocumentOperations(before, operations)
    if (!staged.success) {
      const failedIndex = staged.failedIndex === undefined ? undefined : sourceIndexes?.[staged.failedIndex] ?? staged.failedIndex
      return withRequest("INVALID_INPUT", staged.error, {
        details: failedIndex === undefined ? undefined : { operationIndex: failedIndex },
      })
    }
    // Agents author structure, not styling: hand styling an agent write adds is
    // dropped (and reported) so every agent doc stays on its theme.
    let policyDiagnostics: DesignDiagnostic[] = []
    if (AGENT_ACTOR_SOURCES.has(actorResult.data.source) && envelope.operations.some((operation) => AGENT_AUTHORING_OPERATIONS.has(operation.name))) {
      const policed = enforceAgentDesignPolicy(before, staged.state)
      staged.state = policed.state
      policyDiagnostics = policed.diagnostics
    }
    const applied = stateChanged(before, staged.state)
    const changes = deriveDocumentChanges(before, staged.state)
    let updatedAt = validatedDocument.data.updatedAt
    if (applied) {
      try {
        updatedAt = now()
      } catch {
        return withRequest("INTERNAL", "The document update timestamp could not be generated.")
      }
    }
    const candidate = UNDERLEAF_DOCUMENT_SCHEMA.safeParse({ ...validatedDocument.data, ...staged.state, updatedAt })
    if (!candidate.success) return withRequest("DOCUMENT_INVALID", candidate.error.issues[0]?.message ?? "The edited document failed V2 validation.")
    const diagnostics = writeDiagnostics(
      await documentDiagnostics(candidate.data.content, candidate.data.publishing, options.checkDocument, [
        ...(rebasedOver ? [{ code: "revision-merged", severity: "info" as const, message: `The document changed since your revision (${rebasedOver} block${rebasedOver === 1 ? "" : "s"} or settings edited by someone else). Your batch touched none of them and gives the same result on the current document, so it was applied there; their edits are kept.` }] : []),
        ...expansionDiagnostics, ...staged.diagnostics, ...policyDiagnostics,
      ]),
      changes,
    )

    let candidateRevision: string
    try {
      candidateRevision = await documentRevision(candidate.data)
    } catch {
      return withRequest("INTERNAL", "The updated document revision could not be calculated safely.")
    }
    const preparedResult = preparedSuccess(
      envelope,
      applied,
      candidateRevision,
      changes,
      diagnostics,
    )

    if (signal?.aborted) return withRequest("CANCELLED", "The operation was cancelled before commit.")
    try {
      const committed = await repository.commitMutation({
        target: envelope.target,
        expectedRevision: commitExpectation,
        operationId: envelope.operationId,
        requestHash,
        document: candidate.data,
        actor: actorResult.data,
        applied,
        changes,
        summary: summarizeChange(changes, envelope.reason),
        diagnostics,
        preparedResult,
      }, signal)
      switch (committed.kind) {
        case "committed":
          if (committed.receipt.operationId !== envelope.operationId) {
            return withRequest("COMMIT_UNKNOWN", "The repository returned a receipt for a different operation.", {
              retryable: true,
              recoveryAction: `Look up operation ${envelope.operationId} before retrying.`,
            })
          }
          if (committed.receipt.requestHash !== requestHash) return withRequest("OPERATION_ID_REUSED", "The repository receipt is bound to a different operation request.")
          return parseReceiptResult(committed.receipt.result, envelope, requestHash)
        case "conflict":
          return withRequest("STALE_REVISION", "The selected document changed before the operation committed.", {
            retryable: true,
            recoveryAction: "Read the latest document and apply a new operation against its revision.",
            details: { currentRevision: committed.currentRevision },
          })
        case "operation-id-reused":
          return withRequest("OPERATION_ID_REUSED", "This operationId is already bound to a different request.")
        case "unknown":
          return withRequest("COMMIT_UNKNOWN", "The commit result is unknown. Recover its receipt before retrying.", {
            retryable: true,
            recoveryAction: `Look up operation ${envelope.operationId} before retrying.`,
            traceId: committed.traceId,
          })
      }
    } catch {
      return withRequest("COMMIT_UNKNOWN", signal?.aborted
        ? "Cancellation arrived during commit; recover the operation receipt before retrying."
        : "The commit may have succeeded but its acknowledgement was lost.", {
        retryable: true,
        recoveryAction: `Look up operation ${envelope.operationId} before retrying.`,
      })
    }
  }

  return { apply }
}
