import { compileEquationPreview, compileToPdf, warmTypstEngine } from "@/lib/typst"
import { useCompileStore } from "@/lib/compile-store"
import { CompileError } from "@/lib/compile-errors"
import { CONTENT_SCHEMA } from "@/editor/document/schema"
import { plateToTypst } from "./serialize-document"
import type { SourceMapEntry, TypstSerializeOptions, Value } from "./types"

interface WorkerImage {
  id: string
  name: string
  type: string
  buffer: ArrayBuffer
}

interface WorkerAsset {
  nodeId: string
  id: string
  ext: string
}

type WorkerPrepareOptions = Pick<TypstSerializeOptions, "title" | "publishing" | "variables">

type CompileMessage = {
  type: "compile"
  id: number
  source: string
  images: WorkerImage[]
  sourceMap?: SourceMapEntry[]
}

type EquationMessage = { type: "equation"; id: number; equation: string; isBlock: boolean }
type PrepareMessage = { type: "prepare"; id: number; value: Value; options: WorkerPrepareOptions; assets: WorkerAsset[] }

type WorkerMessage =
  | { type: "warm"; id: number }
  | CompileMessage
  | EquationMessage
  | PrepareMessage
  | { type: "cancel"; id: number }

interface CompileResponse {
  id: number
  ok: boolean
  result?: unknown
  error?: { name: string; message: string; kind?: string; details?: string; sourceMap?: SourceMapEntry[]; elapsedMs?: number; initWaitMs?: number; engineWasReady?: boolean; diagnostics?: unknown[] }
}

const scope = self as unknown as {
  postMessage: (message: CompileResponse | { type: "engine_state"; status: string; progress: number | null } | { type: "started"; id: number }, transfer?: Transferable[]) => void
  onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null
}

let running = false
let activeMessage: WorkerMessage | null = null
let activeController: AbortController | null = null
// Queueing preserves independent exports, but each message can retain a full
// Typst source and transferred image buffers. Keep the backlog small so a
// missing abort signal cannot turn into unbounded worker memory or latency.
const MAX_QUEUE_DEPTH = 8
const queue: Array<CompileMessage | EquationMessage | PrepareMessage> = []

// A worker has its own Zustand store; forward engine state to the UI realm.
useCompileStore.subscribe((state, previous) => {
  if (state.engineStatus !== previous.engineStatus || state.engineProgress !== previous.engineProgress) {
    scope.postMessage({ type: "engine_state", status: state.engineStatus, progress: state.engineProgress })
  }
})

function send(response: CompileResponse, transfer: Transferable[] = []): void {
  scope.postMessage(response, transfer)
}

function serializeError(error: unknown): NonNullable<CompileResponse["error"]> {
  return error instanceof CompileError
    ? { name: error.name, message: error.message, kind: error.kind, details: error.details, diagnostics: error.diagnostics, sourceMap: error.sourceMap, elapsedMs: error.elapsedMs, initWaitMs: error.initWaitMs, engineWasReady: error.engineWasReady }
    : { name: error instanceof Error ? error.name : "Error", message: error instanceof Error ? error.message : String(error) }
}

function invalidContentError(value: Value, issue: { path?: PropertyKey[]; message?: string }): CompileError {
  const path = (issue.path ?? []).filter((part): part is string | number => typeof part === "string" || typeof part === "number")
  return new CompileError("Document content does not match the canonical V2 schema", {
    kind: "validation",
    diagnostics: [{
      severity: "error",
      phase: "validation",
      blockId: typeof path[0] === "number" && Array.isArray(value)
        ? (value[path[0]] as { id?: unknown } | undefined)?.id as string | undefined
        : undefined,
      message: issue.message ?? "Invalid document content",
    }],
    details: path.join(".") || "content",
  })
}

async function process(message: CompileMessage | EquationMessage | PrepareMessage): Promise<void> {
  running = true
  activeMessage = message
  activeController = new AbortController()
  const signal = activeController.signal
  scope.postMessage({ type: "started", id: message.id })
  try {
    if (message.type === "equation") {
      const pdf = await compileEquationPreview(message.equation, message.isBlock, signal)
      send({ id: message.id, ok: true, result: { pdf } }, [pdf.buffer])
      return
    }
    if (message.type === "prepare") {
      const canonical = CONTENT_SCHEMA.safeParse(message.value)
      if (!canonical.success) throw invalidContentError(message.value, canonical.error.issues[0] ?? {})
      const assets = new Map(message.assets.map((asset) => [
        asset.nodeId,
        // The serializer only needs the generated path metadata. Files stay
        // on the main thread and are transferred by the compile request.
        { id: asset.id, ext: asset.ext },
      ]))
      const result = plateToTypst(canonical.data as Value, {
        ...message.options,
        assets,
      })
      send({ id: message.id, ok: true, result })
      return
    }
    const images = message.images.map((image) => ({
      id: image.id,
      name: image.name,
      type: image.type,
      buffer: image.buffer,
    }))
    const result = await compileToPdf(message.source, images, signal, message.sourceMap)
    send({ id: message.id, ok: true, result }, [result.pdf.buffer])
  } catch (error) {
    send({ id: message.id, ok: false, error: serializeError(error) })
  } finally {
    running = false
    activeMessage = null
    activeController = null
    const next = queue.shift()
    if (next) void process(next)
  }
}

scope.onmessage = (event: MessageEvent<WorkerMessage>) => {
  const message = event.data
  if (!message || typeof message.id !== "number") return
  if (message.type === "cancel") {
    if (activeMessage?.id === message.id) activeController?.abort()
    const index = queue.findIndex((queued) => queued.id === message.id)
    if (index !== -1) queue.splice(index, 1)
    return
  }
  if (message.type === "warm") {
    scope.postMessage({ type: "started", id: message.id })
    void warmTypstEngine().then(
      () => send({ id: message.id, ok: true, result: undefined }),
      (error) => send({ id: message.id, ok: false, error: serializeError(error) }),
    )
    return
  }
  if (running) {
    // Preview callers cancel their own obsolete revisions. Independent exports,
    // agent verification, and equation previews must all retain their results.
    if (queue.length >= MAX_QUEUE_DEPTH) {
      send({
        id: message.id,
        ok: false,
        error: {
          name: "QueueFullError",
          message: "The PDF compilation queue is busy. Please wait for active exports to finish and try again.",
        },
      })
      return
    }
    queue.push(message)
    return
  }
  void process(message)
}
