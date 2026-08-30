import type { SourceMapEntry } from "./types"
import type { CompileResult } from "@/lib/typst"
import { CompileError } from "@/lib/compile-errors"

interface PreparedImage {
  id: string
  file: File
}

interface WorkerResult {
  id: number
  ok: boolean
  result?: CompileResult
  error?: { name: string; message: string; kind?: string; details?: string; diagnostics?: CompileResult["diagnostics"] }
}

let worker: Worker | null = null
let nextId = 0

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL("./compile-worker.ts", import.meta.url), { type: "module" })
  worker.addEventListener("error", () => {
    worker?.terminate()
    worker = null
  })
  return worker
}

function errorFromWorker(error: NonNullable<WorkerResult["error"]>): Error {
  if (error.name === "CompileError") {
    return new CompileError(error.message, {
      kind: error.kind as any,
      details: error.details,
      diagnostics: error.diagnostics,
    })
  }
  const result = new Error(error.message)
  result.name = error.name
  return result
}

export function compileInWorker(
  source: string,
  images: PreparedImage[] = [],
  sourceMap?: SourceMapEntry[],
  signal?: AbortSignal,
): Promise<CompileResult> {
  if (typeof Worker === "undefined") {
    return Promise.reject(new Error("Worker unavailable"))
  }
  const instance = getWorker()
  const id = ++nextId
  return new Promise<CompileResult>((resolve, reject) => {
    let settled = false
    const cleanup = () => {
      instance.removeEventListener("message", onMessage)
      instance.removeEventListener("error", onError)
      signal?.removeEventListener("abort", onAbort)
    }
    const onError = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error("Typst worker failed"))
    }
    const onAbort = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new DOMException("Compilation aborted", "AbortError"))
    }
    const onMessage = (event: MessageEvent<WorkerResult>) => {
      if (event.data?.id !== id || settled) return
      settled = true
      cleanup()
      if (event.data.ok && event.data.result) resolve(event.data.result)
      else reject(errorFromWorker(event.data.error ?? { name: "Error", message: "Worker compilation failed" }))
    }
    instance.addEventListener("message", onMessage)
    instance.addEventListener("error", onError)
    signal?.addEventListener("abort", onAbort, { once: true })
    if (signal?.aborted) return onAbort()
    Promise.all(images.map((image) => image.file.arrayBuffer())).then((fileBuffers) => {
      if (settled) return
      const transfer: Transferable[] = fileBuffers
      instance.postMessage({
        id,
        source,
        sourceMap,
        images: images.map((image, index) => ({ id: image.id, name: image.file.name, type: image.file.type, buffer: fileBuffers[index] })),
      }, transfer)
    }).catch((error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    })
  })
}
