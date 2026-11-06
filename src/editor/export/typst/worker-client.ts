import { isLocalMode, LOCAL_WORKER_NAME } from "@/lib/product-mode"
import type { CompileResult } from "@/lib/typst"
import { useCompileStore, type EngineStatus } from "@/lib/compile-store"
import { CompileError } from "@/lib/compile-errors"
import type { Value, TypstSerializeOptions } from "./types"
import type { SourceMapEntry } from "./types"
import type { SerializeDocumentResult } from "./serialize-document"
import {
  parseWorkerNotification,
  parseWorkerResponse,
  TYPST_WORKER_PROTOCOL_VERSION,
  type WorkerRequest,
  type WorkerResponse,
  type WorkerAsset,
} from "./worker-rpc"
import type { CompilerHealth, CompilerLifecycleState, TypstCompilerClient } from "./compiler-contract"

interface PreparedImage {
  id: string
  file: File
}

export type { WorkerAsset }

let worker: Worker | null = null
let nextId = 0
let lifecycle: CompilerLifecycleState = "idle"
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
  worker = new Worker(new URL("./compile-worker.ts", import.meta.url), { type: "module", name: isLocalMode() ? LOCAL_WORKER_NAME : "underleaf-compile" })
  const instance = worker
  worker.addEventListener("message", (event: MessageEvent<unknown>) => {
    if (worker !== instance) return
    const notification = parseWorkerNotification(event.data)
    if (notification) {
      if (notification.type === "engine_state") {
        useCompileStore.setState({ engineStatus: notification.status, engineProgress: notification.progress })
      } else if (notification.type === "started") {
        if (!watchdogs.has(notification.id)) {
          watchdogs.set(notification.id, setTimeout(() => {
            if (worker !== instance) return
            instance.terminate()
            worker = null
            failPending(new CompileError("The PDF engine stopped responding. Please retry.", { kind: "timeout" }))
            lifecycle = "failed"
            useCompileStore.setState({ engineStatus: "idle", engineProgress: null })
          }, 120_000))
        }
      }
      return
    }
    const message = parseWorkerResponse(event.data)
    if (!message) return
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
    lifecycle = "failed"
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

export function warmTypstWorker(signal?: AbortSignal): Promise<void> {
  return request<void>({ type: "warm", id: ++nextId }, [], signal)
}

export interface WorkerHealth {
  status: EngineStatus
  progress: number | null
}

export function getTypstWorkerHealth(): Promise<WorkerHealth> {
  return request<WorkerHealth>({ type: "health", id: ++nextId })
}

export function getTypstWorkerVersion(): Promise<number> {
  return request<{ version: number }>({ type: "version", id: ++nextId }).then((result) => result.version)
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
  lifecycle = "idle"
  useCompileStore.setState({ engineStatus: "idle", engineProgress: null })
}

/** Gracefully reject worker requests before disposing the isolated compiler. */
export async function disposeTypstWorker(): Promise<void> {
  if (!worker) {
    lifecycle = "disposed"
    return
  }
  try {
    await request<void>({ type: "dispose", id: ++nextId })
  } finally {
    resetTypstWorker()
    lifecycle = "disposed"
  }
}

export { TYPST_WORKER_PROTOCOL_VERSION }

async function warmCompiler(signal?: AbortSignal): Promise<void> {
  lifecycle = "warming"
  try {
    await warmTypstWorker(signal)
    lifecycle = "ready"
  } catch (error) {
    lifecycle = "failed"
    throw error
  }
}

async function prepareWithCompiler(
  value: Value,
  options: TypstSerializeOptions,
  assets: WorkerAsset[] = [],
  signal?: AbortSignal,
): Promise<SerializeDocumentResult> {
  try {
    const result = await prepareDocumentInWorker(value, options, assets, signal)
    lifecycle = "ready"
    return result
  } catch (error) {
    lifecycle = "failed"
    throw error
  }
}

async function compileWithCompiler(
  source: string,
  images: PreparedImage[] = [],
  sourceMap?: SourceMapEntry[],
  signal?: AbortSignal,
): Promise<CompileResult> {
  lifecycle = "compiling"
  try {
    const result = await compileInWorker(source, images, sourceMap, signal)
    lifecycle = "ready"
    return result
  } catch (error) {
    lifecycle = "failed"
    throw error
  }
}

async function equationWithCompiler(equation: string, isBlock: boolean, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  lifecycle = "compiling"
  try {
    const result = await compileEquationInWorker(equation, isBlock, signal)
    lifecycle = "ready"
    return result
  } catch (error) {
    lifecycle = "failed"
    throw error
  }
}

async function healthWithCompiler(): Promise<CompilerHealth> {
  const health = await getTypstWorkerHealth()
  return {
    lifecycle,
    engineStatus: health.status,
    progress: health.progress,
    protocolVersion: TYPST_WORKER_PROTOCOL_VERSION,
  }
}

/** Stable compiler boundary used by export and preview services. */
export const typstCompilerClient: TypstCompilerClient = {
  protocolVersion: TYPST_WORKER_PROTOCOL_VERSION,
  warm: warmCompiler,
  prepare: prepareWithCompiler,
  compile: compileWithCompiler,
  equation: equationWithCompiler,
  health: healthWithCompiler,
  dispose: disposeTypstWorker,
}
