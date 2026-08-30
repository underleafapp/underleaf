import { compileEquationPreview, compileToPdf, warmTypstEngine } from "@/lib/typst"
import { CompileError } from "@/lib/compile-errors"
import type { SourceMapEntry } from "./types"

interface WorkerImage {
  id: string
  name: string
  type: string
  buffer: ArrayBuffer
}

type CompileMessage = {
  type: "compile"
  id: number
  source: string
  images: WorkerImage[]
  sourceMap?: SourceMapEntry[]
}

type EquationMessage = { type: "equation"; id: number; equation: string; isBlock: boolean }

type WorkerMessage =
  | { type: "warm"; id: number }
  | CompileMessage
  | EquationMessage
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
let pending: CompileMessage | EquationMessage | null = null
const cancelled = new Set<number>()

function send(response: CompileResponse, transfer: Transferable[] = []): void {
  if (!cancelled.has(response.id)) scope.postMessage(response, transfer)
}

function serializeError(error: unknown): NonNullable<CompileResponse["error"]> {
  return error instanceof CompileError
    ? { name: error.name, message: error.message, kind: error.kind, details: error.details, diagnostics: error.diagnostics }
    : { name: error instanceof Error ? error.name : "Error", message: error instanceof Error ? error.message : String(error) }
}

async function process(message: CompileMessage | EquationMessage): Promise<void> {
  running = true
  try {
    if (message.type === "equation") {
      const pdf = await compileEquationPreview(message.equation, message.isBlock)
      send({ id: message.id, ok: true, result: { pdf } }, [pdf.buffer])
      return
    }
    const images = message.images.map((image) => ({
      id: image.id,
      file: new File([image.buffer], image.name, { type: image.type }),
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
    )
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
