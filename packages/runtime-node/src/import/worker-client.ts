import { Worker } from "node:worker_threads"
import { AGENT_ERROR_CODES } from "@underleaf/contracts/agent/results"
import type { OperationContext } from "@underleaf/application-core/render"
import { z } from "zod"
import { RuntimeError, checkAbort } from "../errors"
import { resolveNodeWorkerScript } from "../workers/worker-script"
import { isStandaloneBinary, standaloneThreadEntry, standaloneWorkerEnvironment } from "../standalone"
import { IMPORT_WORKER_RESULT_SCHEMA, type ImportWorkerResult } from "./worker-protocol"

export interface ImportWorkerProgress {
  type: "progress"
  completed: number
  total: number
  message?: string
}

export interface ImportWorkerSuccess<T> {
  type: "success"
  value: T
}

export interface ImportWorkerFailure {
  type: "failure"
  code: (typeof AGENT_ERROR_CODES)[number]
  message: string
}

export type ImportWorkerMessage<T> = ImportWorkerProgress | ImportWorkerSuccess<T> | ImportWorkerFailure

const failureSchema = z.object({
  type: z.literal("failure"),
  code: z.enum(AGENT_ERROR_CODES),
  message: z.string().trim().min(1).max(2000),
}).strict()

const progressSchema = z.object({
  type: z.literal("progress"),
  completed: z.number().finite().nonnegative(),
  total: z.number().finite().positive(),
  message: z.string().max(500).optional(),
}).strict()

const DEFAULT_TIMEOUT_MS = 5 * 60_000
const successSchema = z.object({ type: z.literal("success"), value: IMPORT_WORKER_RESULT_SCHEMA }).strict()

/** Runs each parser in a private worker so cancellation also stops native or CPU-bound work. */
export async function runImportWorker(
  workerName: "docx-worker" | "pdf-worker" | "html-worker" | "image-worker",
  payload: unknown,
  context?: OperationContext,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<ImportWorkerResult> {
  checkAbort(context?.signal)
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 30 * 60_000) {
    throw new RuntimeError("INVALID_INPUT", "Import worker timeout must be between 1 second and 30 minutes.")
  }

  const startedAt = Date.now()
  const standalone = isStandaloneBinary()
  const extension = import.meta.url.endsWith(".ts") ? ".ts" : ".js"
  const workerPath = standalone ? standaloneThreadEntry() : await resolveNodeWorkerScript(workerName, new URL(`./${workerName}${extension}`, import.meta.url), context?.signal)
  checkAbort(context?.signal)
  if (Date.now() - startedAt >= timeoutMs) {
    throw new RuntimeError("TIMEOUT", "The document import exceeded its time limit.")
  }
  // The single-file executable re-enters its own entry module in the worker's role.
  const worker = new Worker(workerPath, standalone ? { workerData: payload, env: standaloneWorkerEnvironment(workerName) } : { workerData: payload })

  return new Promise<ImportWorkerResult>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => finish(
      new RuntimeError("TIMEOUT", "The document import exceeded its time limit."),
    ), Math.max(1, timeoutMs - (Date.now() - startedAt)))

    const cleanup = (): void => {
      clearTimeout(timer)
      context?.signal?.removeEventListener("abort", onAbort)
      worker.removeAllListeners()
    }

    const finish = (error?: Error, value?: ImportWorkerResult): void => {
      if (settled) return
      settled = true
      cleanup()
      void worker.terminate().catch(() => undefined).finally(() => {
        if (error) reject(error)
        else if (value) resolve(value)
        else reject(new RuntimeError("INTERNAL", "The document import worker returned no result."))
      })
    }

    const onAbort = (): void => finish(
      new RuntimeError("CANCELLED", "Document import was cancelled.", { cause: context?.signal?.reason }),
    )

    context?.signal?.addEventListener("abort", onAbort, { once: true })
    if (context?.signal?.aborted) {
      onAbort()
      return
    }

    worker.on("message", (message: unknown) => {
      const progress = progressSchema.safeParse(message)
      if (progress.success) {
        context?.onProgress?.({
          completed: progress.data.completed,
          total: progress.data.total,
          ...(progress.data.message ? { message: progress.data.message } : {}),
        })
        return
      }

      const failure = failureSchema.safeParse(message)
      if (failure.success) {
        finish(new RuntimeError(failure.data.code, failure.data.message))
        return
      }

      const success = successSchema.safeParse(message)
      if (success.success) {
        finish(undefined, success.data.value)
        return
      }
      finish(new RuntimeError("INTERNAL", "The document import worker returned an invalid response.", { cause: success.error }))
    })

    worker.once("error", (error) => {
      finish(new RuntimeError("INTERNAL", "The document import worker failed.", { cause: error }))
    })
    worker.once("exit", (code) => {
      if (!settled && code !== 0) {
        finish(new RuntimeError("INTERNAL", `The document import worker exited with status ${code}.`))
      } else if (!settled) {
        finish(new RuntimeError("INTERNAL", "The document import worker exited without a result."))
      }
    })
  })
}
