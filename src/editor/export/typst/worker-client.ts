import type { CompileResult } from "@/lib/typst"
import { useCompileStore, type EngineStatus } from "@/lib/compile-store"
import { CompileError } from "@/lib/compile-errors"
import type { Value, TypstSerializeOptions } from "./types"
import type { SerializeDocumentResult } from "./serialize-document"
import type { SourceMapEntry } from "./types"

interface PreparedImage {
  id: string
  file: File
}

interface WorkerImage {
  id: string
  name: string
  type: string
  buffer: ArrayBuffer
}

export interface WorkerAsset {
  nodeId: string
  id: string
  ext: string
}

type WorkerPrepareOptions = Pick<TypstSerializeOptions, "title" | "publishing" | "variables">

type WorkerRequest =
  | { type: "warm"; id: number }
  | { type: "compile"; id: number; source: string; images: WorkerImage[]; sourceMap?: SourceMapEntry[] }
  | { type: "prepare"; id: number; value: Value; options: WorkerPrepareOptions; assets: WorkerAsset[] }
  | { type: "equation"; id: number; equation: string; isBlock: boolean }
  | { type: "cancel"; id: number }

interface WorkerResponse {
  id: number
  ok: boolean
  result?: CompileResult | SerializeDocumentResult | { pdf: Uint8Array<ArrayBuffer> }
  error?: { name: string; message: string; kind?: string; details?: string; sourceMap?: SourceMapEntry[]; elapsedMs?: number; initWaitMs?: number; engineWasReady?: boolean; diagnostics?: CompileResult["diagnostics"] }
}

let worker: Worker | null = null
let nextId = 0
const pending = new Map<number, {
  resolve: (value: WorkerResponse["result"]) => void
  reject: (reason: unknown) => void
}>()

const watchdogs = new Map<number, ReturnType<typeof setTimeout>>()

function failPending(error: Error): void {
  for (const timer of watchdogs.values()) clearTimeout(timer)
  watchdogs.clear()
  for (const request of pending.values()) request.reject(error)
  pending.clear()
}

function getWorker(): Worker {
  if (typeof Worker === "undefined") throw new Error("Worker unavailable")
  if (worker) return worker
  worker = new Worker(new URL("./compile-worker.ts", import.meta.url), { type: "module" })
  const instance = worker
  worker.addEventListener("message", (event: MessageEvent<WorkerResponse | { type: "engine_state"; status: EngineStatus; progress: number | null } | { type: "started"; id: number }>) => {
    if (worker !== instance) return
    const message = event.data
    if ("type" in message) {
      if (message.type === "engine_state") {
        useCompileStore.setState({ engineStatus: message.status, engineProgress: message.progress })
      } else if (message.type === "started") {
        if (!watchdogs.has(message.id)) {
          watchdogs.set(message.id, setTimeout(() => {
            if (worker !== instance) return
            instance.terminate()
            worker = null
            failPending(new CompileError("The PDF engine stopped responding. Please retry.", { kind: "timeout" }))
            useCompileStore.setState({ engineStatus: "idle", engineProgress: null })
          }, 120_000))
        }
      }
      return
    }
    clearTimeout(watchdogs.get(message.id))
    watchdogs.delete(message.id)
    const request = pending.get(message?.id)
    if (!request) return
    pending.delete(message.id)
    if (message.ok) request.resolve(message.result)
    else request.reject(errorFromWorker(message.error ?? { name: "Error", message: "Typst worker failed" }))
  })
  worker.addEventListener("error", () => {
    if (worker !== instance) return
    failPending(new Error("Typst worker failed"))
    worker?.terminate()
    worker = null
    useCompileStore.setState({ engineStatus: "idle", engineProgress: null })
  })
  return worker
}

function errorFromWorker(error: NonNullable<WorkerResponse["error"]>): Error {
  if (error.name === "CompileError") {
    return new CompileError(error.message, {
      kind: error.kind as CompileError["kind"],
      details: error.details,
      diagnostics: error.diagnostics,
      sourceMap: error.sourceMap,
      elapsedMs: error.elapsedMs,
      initWaitMs: error.initWaitMs,
      engineWasReady: error.engineWasReady,
    })
  }
  if (error.name === "AbortError") return new DOMException(error.message, "AbortError")
  const result = new Error(error.message)
  result.name = error.name
  return result
}

function request<T>(message: WorkerRequest, transfer: Transferable[] = [], signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(new DOMException("Compilation aborted", "AbortError"))
  let instance: Worker
  try {
    instance = getWorker()
  } catch (error) {
    return Promise.reject(error)
  }
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort)
    }
    const onAbort = () => {
      if (!pending.delete(message.id)) return
      cleanup()
      try { instance.postMessage({ type: "cancel", id: message.id } satisfies WorkerRequest) } catch { /* already stopped */ }
      reject(new DOMException("Compilation aborted", "AbortError"))
    }
    pending.set(message.id, {
      resolve: (result) => {
        cleanup()
        resolve(result as T)
      },
      reject: (error) => {
        cleanup()
        reject(error)
      },
    })
    signal?.addEventListener("abort", onAbort, { once: true })
    if (signal?.aborted) return onAbort()
    try {
      instance.postMessage(message, transfer)
    } catch (error) {
      pending.delete(message.id)
      cleanup()
      reject(error)
    }
  })
}

export function warmTypstWorker(): Promise<void> {
  return request<void>({ type: "warm", id: ++nextId })
}

function isBinaryFile(value: unknown): boolean {
  if (!value || typeof value !== "object") return false
  if (typeof Blob !== "undefined" && value instanceof Blob) return true
  return typeof (value as { arrayBuffer?: unknown }).arrayBuffer === "function"
}

/**
 * Remove transient File/Blob handles before handing the editor value to a
 * worker. The media pass has already resolved those handles into its asset
 * manifest; cloning them here would copy the image bytes on the main thread
 * for no serialization benefit.
 */
function copyValueForWorker(value: unknown): unknown {
  if (isBinaryFile(value)) return undefined
  if (Array.isArray(value)) return value.map(copyValueForWorker)
  if (!value || typeof value !== "object") return value
  const copy: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (key === "file" && isBinaryFile(child)) continue
    const next = copyValueForWorker(child)
    if (next !== undefined) copy[key] = next
  }
  return copy
}

/** Serialize and validate a Plate value in the isolated worker. */
export function prepareDocumentInWorker(
  value: Value,
  options: TypstSerializeOptions,
  assets: WorkerAsset[] = [],
  signal?: AbortSignal,
): Promise<SerializeDocumentResult> {
  const requestId = ++nextId
  return request<SerializeDocumentResult>({
    type: "prepare",
    id: requestId,
    value: copyValueForWorker(value) as Value,
    options: {
      title: options.title,
      publishing: options.publishing,
      variables: options.variables,
    },
    assets,
  }, [], signal)
}

export async function compileInWorker(
  source: string,
  images: PreparedImage[] = [],
  sourceMap?: SourceMapEntry[],
  signal?: AbortSignal,
): Promise<CompileResult> {
  const buffers = await Promise.all(images.map((image) => image.file.arrayBuffer()))
  if (signal?.aborted) throw new DOMException("Compilation aborted", "AbortError")
  const requestId = ++nextId
  return request<CompileResult>({
    type: "compile",
    id: requestId,
    source,
    sourceMap,
    images: images.map((image, index) => ({
      id: image.id,
      name: image.file.name,
      type: image.file.type,
      buffer: buffers[index],
    })),
  }, buffers, signal)
}

export async function compileEquationInWorker(equation: string, isBlock: boolean, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const result = await request<{ pdf: Uint8Array<ArrayBuffer> }>({
    type: "equation",
    id: ++nextId,
    equation,
    isBlock,
  }, [], signal)
  return result.pdf
}

/** Recreate the isolated compiler after an explicit hard failure. */
export function resetTypstWorker(): void {
  failPending(new Error("Typst worker reset"))
  worker?.terminate()
  worker = null
  useCompileStore.setState({ engineStatus: "idle", engineProgress: null })
}
