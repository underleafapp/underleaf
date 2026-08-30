import { compileEquationPreview, compileToPdf, warmTypstEngine } from "@/lib/typst"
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
  error?: { name: string; message: string; kind?: string; details?: string; diagnostics?: unknown[] }
}

const scope = self as unknown as {
  postMessage: (message: CompileResponse, transfer?: Transferable[]) => void
  onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null
}

let running = false
let pending: CompileMessage | EquationMessage | PrepareMessage | null = null
const cancelled = new Set<number>()

function send(response: CompileResponse, transfer: Transferable[] = []): void {
  if (!cancelled.has(response.id)) scope.postMessage(response, transfer)
}

function serializeError(error: unknown): NonNullable<CompileResponse["error"]> {
  return error instanceof CompileError
    ? { name: error.name, message: error.message, kind: error.kind, details: error.details, diagnostics: error.diagnostics }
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
  try {
    if (message.type === "equation") {
      const pdf = await compileEquationPreview(message.equation, message.isBlock)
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
    const result = await compileToPdf(message.source, images, undefined, message.sourceMap)
    send({ id: message.id, ok: true, result }, [result.pdf.buffer])
  } catch (error) {
    send({ id: message.id, ok: false, error: serializeError(error) })
  } finally {
    cancelled.delete(message.id)
    running = false
    const next = pending
    pending = null
    if (next) void process(next)
  }
}

scope.onmessage = (event: MessageEvent<WorkerMessage>) => {
  const message = event.data
  if (!message || typeof message.id !== "number") return
  if (message.type === "cancel") {
    cancelled.add(message.id)
    if (pending?.id === message.id) pending = null
    return
  }
  if (message.type === "warm") {
    void warmTypstEngine().then(
      () => send({ id: message.id, ok: true, result: undefined }),
      (error) => send({ id: message.id, ok: false, error: serializeError(error) }),
    ).finally(() => cancelled.delete(message.id))
    return
  }
  if (running) {
    if (pending) {
      send({ id: pending.id, ok: false, error: { name: "AbortError", message: "Compilation superseded" } })
    }
    pending = message
    return
  }
  void process(message)
}
