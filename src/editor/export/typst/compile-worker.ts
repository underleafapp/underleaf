import { compileToPdf } from "@/lib/typst"
import { CompileError } from "@/lib/compile-errors"
import type { SourceMapEntry } from "./types"

interface WorkerImage {
  id: string
  name: string
  type: string
  buffer: ArrayBuffer
}

interface CompileMessage {
  id: number
  source: string
  images: WorkerImage[]
  sourceMap?: SourceMapEntry[]
}

interface CompileResponse {
  id: number
  ok: boolean
  result?: unknown
  error?: { name: string; message: string; kind?: string; details?: string; diagnostics?: unknown[] }
}

const scope = self as unknown as {
  postMessage: (message: CompileResponse, transfer?: Transferable[]) => void
  onmessage: ((event: MessageEvent<CompileMessage>) => void) | null
}
let running = false
let pending: CompileMessage | null = null

function send(response: CompileResponse, transfer: Transferable[] = []): void {
  scope.postMessage(response, transfer)
}

async function process(message: CompileMessage): Promise<void> {
  running = true
  try {
    const images = message.images.map((image) => ({
      id: image.id,
      file: new File([image.buffer], image.name, { type: image.type }),
    }))
    const result = await compileToPdf(message.source, images, undefined, message.sourceMap)
    const pdf = result.pdf
    send({ id: message.id, ok: true, result: { ...result, pdf } }, [pdf.buffer])
  } catch (error) {
    const err = error instanceof CompileError
      ? { name: error.name, message: error.message, kind: error.kind, details: error.details, diagnostics: error.diagnostics }
      : { name: error instanceof Error ? error.name : "Error", message: error instanceof Error ? error.message : String(error) }
    send({ id: message.id, ok: false, error: err })
  } finally {
    running = false
    const next = pending
    pending = null
    if (next) void process(next)
  }
}

scope.onmessage = (event: MessageEvent<CompileMessage>) => {
  const message = event.data
  if (!message || typeof message.id !== "number") return
  if (running) {
    if (pending) send({ id: pending.id, ok: false, error: { name: "AbortError", message: "Compilation superseded" } })
    pending = message
    return
  }
  void process(message)
}
