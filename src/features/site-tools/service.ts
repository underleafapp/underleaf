import {
  DEFAULT_OPTIONS,
  failureResult,
  parseBatchEnvelope,
  boundedDiagnostics,
  serviceError,
  successResult,
  validToolName,
  validateEmptyArgs,
  validateReadArgs,
  withAbort,
  type ActiveToolCall,
  type BatchEnvelope,
} from "./service-runtime"
import {
  applyDocumentBatch,
  undoDocumentBatch,
  type AppliedBatch,
  type MutationContext,
} from "./service-mutations"
import {
  boundedMetadata,
  boundedNodeSelection,
  buildDocumentManifest,
  cloneJson,
  DocumentToolError,
  isRecord,
  readLiveDocument,
  snapshotKey,
  summarizeChanges,
} from "./service-utils"
import type {
  DocumentToolPort,
  DocumentToolRead,
  DocumentToolService,
  DocumentToolServiceOptions,
  DocumentToolName,
  ToolActivity,
  ToolDocumentSnapshot,
  ToolServiceResult,
} from "./types"

interface BatchCacheEntry {
  fingerprint: string
  promise: Promise<ToolServiceResult>
  settled: boolean
}

/**
 * Guarded action service over the editor's current live snapshot. Runtime
 * adapters own Plate application, persistence, compilation, and history.
 */
export function createDocumentToolService(
  port: DocumentToolPort,
  options: DocumentToolServiceOptions = {},
): DocumentToolService {
  const config = { ...DEFAULT_OPTIONS, ...options }
  const listeners = new Set<(activity: ToolActivity | null) => void>()
  const activeCalls = new Set<ActiveToolCall>()
  const cache = new Map<string, BatchCacheEntry>()
  let disposed = false
  let mutationInFlight = false
  let activity: ToolActivity | null = null
  let boundDocumentId: string | null = null
  let changeBaseline: ToolDocumentSnapshot | null = null
  let lastApplied: AppliedBatch | null = null
  let observedRevision: string | null = null
  let observedSnapshotKey: string | null = null

  try {
    const initial = readLiveDocument(() => port.read())
    boundDocumentId = initial.documentId
    changeBaseline = cloneJson(initial.snapshot)
    observedRevision = initial.revision
    observedSnapshotKey = snapshotKey(initial.snapshot)
  } catch {
    // The service can be created before a document finishes loading. The first
    // successful read binds it to that document; it never rebinds afterward.
  }

  const publish = (next: ToolActivity | null) => {
    activity = next && lastApplied && !next.appliedRevision
      ? { ...next, appliedRevision: lastApplied.revision }
      : next
    for (const listener of listeners) listener(activity)
  }

  const readCurrent = (): DocumentToolRead => {
    const current = readLiveDocument(() => port.read())
    if (boundDocumentId === null) {
      boundDocumentId = current.documentId
      changeBaseline = cloneJson(current.snapshot)
    } else if (current.documentId !== boundDocumentId) {
      throw new DocumentToolError("DOCUMENT_CHANGED", "The open document changed while these tools were active")
    }
    const currentKey = snapshotKey(current.snapshot)
    if (observedRevision === current.revision && observedSnapshotKey !== currentKey) {
      throw new DocumentToolError("REVISION_COLLISION", "The document reused a revision for different native content")
    }
    observedRevision = current.revision
    observedSnapshotKey = currentKey
    return current
  }

  const publishResult = (id: string, toolName: DocumentToolName, startedAt: number, outcome: ToolServiceResult) => {
    const status = outcome.success
      ? outcome.applied === true && outcome.saved === false ? "partial" : "succeeded"
      : outcome.applied === true ? "partial" : outcome.error?.code === "CANCELLED" ? "cancelled" : "failed"
    const message = outcome.success
      ? outcome.applied === true ? "Changes applied and saved" : "Completed"
      : outcome.applied === true ? "Changes are applied; saving or verification needs attention" : outcome.error?.message ?? "Failed"
    publish({
      id,
      toolName,
      status,
      message,
      startedAt,
      updatedAt: Date.now(),
      result: outcome,
      ...(outcome.appliedRevision ? { appliedRevision: outcome.appliedRevision } : {}),
    })
  }

  const run = async (
    toolName: DocumentToolName,
    id: string,
    externalSignal: AbortSignal | undefined,
    action: (active: ActiveToolCall) => Promise<ToolServiceResult>,
  ): Promise<ToolServiceResult> => {
    if (disposed) return failureResult(toolName, "SERVICE_DISPOSED", "The live document tools are no longer active")
    const startedAt = Date.now()
    const active: ActiveToolCall = { controller: new AbortController(), activityId: id, toolName, startedAt }
    const abortFromCaller = () => active.controller.abort()
    if (externalSignal?.aborted) active.controller.abort()
    else externalSignal?.addEventListener("abort", abortFromCaller, { once: true })
    activeCalls.add(active)
    publish({ id, toolName, status: "running", message: toolName, startedAt, updatedAt: startedAt })

    let outcome: ToolServiceResult
    try {
      if (active.controller.signal.aborted) throw new DocumentToolError("CANCELLED", "Operation was cancelled")
      outcome = await action(active)
    } catch (error) {
      const details = serviceError(error)
      outcome = failureResult(toolName, details.code, details.message)
    } finally {
      externalSignal?.removeEventListener("abort", abortFromCaller)
      activeCalls.delete(active)
    }
    const current = [...activeCalls].at(-1)
    if (current) {
      publish({
        id: current.activityId,
        toolName: current.toolName,
        status: "running",
        message: current.toolName,
        startedAt: current.startedAt,
        updatedAt: Date.now(),
      })
    } else {
      publishResult(id, toolName, startedAt, outcome)
    }
    return outcome
  }

  const mutationContext: MutationContext = {
    port,
    config,
    readCurrent,
    getMutationInFlight: () => mutationInFlight,
    setMutationInFlight: (value) => { mutationInFlight = value },
    getLastApplied: () => lastApplied,
    setLastApplied: (value) => { lastApplied = value },
  }

  const getContext = (args: unknown, signal?: AbortSignal): Promise<ToolServiceResult> => {
    const toolName = "getDocumentContext" as const
    const id = crypto.randomUUID()
    return run(toolName, id, signal, async () => {
      validateEmptyArgs(toolName, args)
      const current = readCurrent()
      const metadata = boundedMetadata(current.snapshot)
      const manifest = buildDocumentManifest(current.snapshot.content)
      return successResult(toolName, {
        documentId: current.documentId,
        revision: current.revision,
        title: current.snapshot.title,
        publishing: metadata.publishing,
        variables: metadata.variables,
        publishingTruncated: metadata.publishingTruncated,
        variablesTruncated: metadata.variablesTruncated,
        manifest: manifest.text,
        manifestTruncated: manifest.truncated,
        writable: current.writable,
      })
    })
  }

  const readDocument = (args: unknown, signal?: AbortSignal): Promise<ToolServiceResult> => {
    const toolName = "readDocument" as const
    const id = crypto.randomUUID()
    return run(toolName, id, signal, async () => {
      const input = validateReadArgs(args)
      const current = readCurrent()
      const selection = boundedNodeSelection(
        current.snapshot.content,
        input,
        config.readNodeLimit,
        Math.max(1_024, config.readByteLimit - 12_000),
      )
      const metadata = boundedMetadata(current.snapshot)
      return successResult(toolName, {
        documentId: current.documentId,
        revision: current.revision,
        title: current.snapshot.title,
        publishing: metadata.publishing,
        variables: metadata.variables,
        publishingTruncated: metadata.publishingTruncated,
        variablesTruncated: metadata.variablesTruncated,
        nodes: selection.nodes,
        nodesTruncated: selection.truncated,
        writable: current.writable,
      })
    })
  }

  const trimCache = () => {
    while (cache.size > config.maxCachedOperations) {
      const oldest = [...cache.entries()].find(([, entry]) => entry.settled)
      if (!oldest) return
      cache.delete(oldest[0])
    }
  }

  const executeBatch = (envelope: BatchEnvelope, fingerprint: string, signal?: AbortSignal): Promise<ToolServiceResult> => {
    const existing = cache.get(envelope.operationId)
    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        return Promise.resolve(failureResult("applyDocumentChanges", "OPERATION_ID_REUSED", "operationId was already used with different arguments"))
      }
      return existing.promise
    }

    const promise = Promise.resolve().then(() => run(
      "applyDocumentChanges",
      envelope.operationId,
      signal,
      (active) => applyDocumentBatch(envelope, active, mutationContext),
    ))
    const entry: BatchCacheEntry = { fingerprint, promise, settled: false }
    cache.set(envelope.operationId, entry)
    trimCache()
    void promise.then((outcome) => {
      entry.settled = true
      if (outcome.error?.code === "BUSY" && cache.get(envelope.operationId) === entry) cache.delete(envelope.operationId)
      trimCache()
    })
    return promise
  }

  const compileDocument = (args: unknown, signal?: AbortSignal): Promise<ToolServiceResult> => {
    const toolName = "compileDocument" as const
    const id = crypto.randomUUID()
    return run(toolName, id, signal, async (active) => {
      validateEmptyArgs(toolName, args)
      const captured = readCurrent()
      const compiled = await withAbort(
        Promise.resolve().then(() => port.compile(cloneJson(captured.snapshot), active.controller.signal)),
        active,
        config.compileTimeoutMs,
        "COMPILE_TIMEOUT",
      )
      const diagnostics = boundedDiagnostics(compiled.diagnostics)
      if (active.controller.signal.aborted) throw new DocumentToolError("CANCELLED", "Compilation was cancelled")
      let current: DocumentToolRead
      try {
        current = readCurrent()
      } catch {
        return failureResult(toolName, "STALE_COMPILE", "The open document changed while compiling", { diagnostics })
      }
      const fresh = current.documentId === captured.documentId
        && current.revision === captured.revision
        && snapshotKey(current.snapshot) === snapshotKey(captured.snapshot)
      if (!fresh) return failureResult(toolName, "STALE_COMPILE", "Compilation completed for an older document revision", { diagnostics })
      return compiled.success
        ? successResult(toolName, { documentId: current.documentId, revision: current.revision, diagnostics })
        : failureResult(toolName, "COMPILE_FAILED", "The document did not compile", { documentId: current.documentId, revision: current.revision, diagnostics })
    })
  }

  const showChanges = (args: unknown, signal?: AbortSignal): Promise<ToolServiceResult> => {
    const toolName = "showChanges" as const
    const id = crypto.randomUUID()
    return run(toolName, id, signal, async () => {
      validateEmptyArgs(toolName, args)
      const current = readCurrent()
      if (!changeBaseline) changeBaseline = cloneJson(current.snapshot)
      return successResult(toolName, {
        documentId: current.documentId,
        revision: current.revision,
        changes: summarizeChanges(changeBaseline, current.snapshot),
      })
    })
  }

  const undoChanges = (args: unknown, signal?: AbortSignal): Promise<ToolServiceResult> => {
    const toolName = "undoDocumentChanges" as const
    if (!isUndoArgs(args)) return Promise.resolve(failureResult(toolName, "INVALID_ARGUMENTS", "expectedAppliedRevision is required"))
    return run(toolName, `undo:${args.expectedAppliedRevision}`, signal, async (active) => {
      if (!hasUndoOnlyExpectedRevision(args)) throw new DocumentToolError("INVALID_ARGUMENTS", "undoDocumentChanges accepts only expectedAppliedRevision")
      return undoDocumentBatch(args.expectedAppliedRevision, active, mutationContext)
    })
  }

  const execute = (name: string, args?: unknown, signal?: AbortSignal): Promise<ToolServiceResult> => {
    if (!validToolName(name)) return Promise.resolve(failureResult("getDocumentContext", "UNSUPPORTED_TOOL", `Unsupported live document tool: ${name}`))
    if (disposed) return Promise.resolve(failureResult(name, "SERVICE_DISPOSED", "The live document tools are no longer active"))
    switch (name) {
      case "getDocumentContext": return getContext(args, signal)
      case "readDocument": return readDocument(args, signal)
      case "applyDocumentChanges": {
        try {
          const parsed = parseBatchEnvelope(args, config)
          return executeBatch(parsed.envelope, parsed.fingerprint, signal)
        } catch (error) {
          const details = serviceError(error)
          return Promise.resolve(failureResult(name, details.code, details.message))
        }
      }
      case "compileDocument": return compileDocument(args, signal)
      case "showChanges": return showChanges(args, signal)
      case "undoDocumentChanges": return undoChanges(args, signal)
    }
  }

  const service: DocumentToolService = {
    execute,
    subscribe(listener) {
      listeners.add(listener)
      listener(activity)
      return () => listeners.delete(listener)
    },
    getActivity: () => activity,
    cancel() {
      for (const active of activeCalls) active.controller.abort()
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const active of activeCalls) active.controller.abort()
      listeners.clear()
      cache.clear()
      lastApplied = null
    },
  }
  return service
}

function isUndoArgs(value: unknown): value is { expectedAppliedRevision: string } {
  return isRecord(value) && typeof value.expectedAppliedRevision === "string" && value.expectedAppliedRevision.length > 0 && value.expectedAppliedRevision.length <= 1_000
}

function hasUndoOnlyExpectedRevision(value: unknown): value is { expectedAppliedRevision: string } {
  return isUndoArgs(value) && Object.keys(value).every((key) => key === "expectedAppliedRevision")
}
