import { spawn } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createHash } from "node:crypto"
import { z } from "zod"
import type { JobStatusResult } from "@underleaf/contracts/agent/jobs"
import { writeAtomicFile } from "../files/io"
import { withFileLock } from "../files/lock"
import { RuntimeError, checkAbort } from "../errors"
import { JobManager } from "./store"
import { JOB_REQUEST_SCHEMA, type JobRequest } from "./requests"
import { isStandaloneBinary, standaloneWorkerEnvironment } from "../standalone"

function canonicalJson(value: unknown, ancestors = new WeakSet<object>()): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value)
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new RuntimeError("INVALID_INPUT", "Job requests cannot contain non-finite numbers.")
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new RuntimeError("INVALID_INPUT", "Job requests cannot contain cycles.")
    ancestors.add(value)
    const serialized = `[${value.map(item => item === undefined ? "null" : canonicalJson(item, ancestors)).join(",")}]`
    ancestors.delete(value)
    return serialized
  }
  if (typeof value === "object" && value !== null) {
    if (ancestors.has(value)) throw new RuntimeError("INVALID_INPUT", "Job requests cannot contain cycles.")
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
      throw new RuntimeError("INVALID_INPUT", "Job requests must contain plain JSON values.")
    }
    ancestors.add(value)
    const entries = Object.entries(value).filter(([, item]) => item !== undefined).sort(([left], [right]) => left.localeCompare(right))
    const serialized = `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item, ancestors)}`).join(",")}}`
    ancestors.delete(value)
    return serialized
  }
  throw new RuntimeError("INVALID_INPUT", "Job requests must contain JSON values.")
}

/** A private child owns each job, independently of CLI exits or MCP reconnects. */
export class DetachedJobRunner {
  constructor(private readonly jobs: JobManager) {}
  async start(input: JobRequest, signal?: AbortSignal, operationId?: string): Promise<JobStatusResult> {
    checkAbort(signal)
    const parsed = JOB_REQUEST_SCHEMA.safeParse(input)
    if (!parsed.success) throw new RuntimeError("INVALID_INPUT", "The job request is invalid.", { details: { issues: parsed.error.issues } })
    const request = parsed.data
    const operation = operationId === undefined ? undefined : z.string().trim().min(1).max(128).safeParse(operationId)
    if (operation && !operation.success) throw new RuntimeError("INVALID_INPUT", "The job operation ID is invalid.")
    let requestHash: string
    try { requestHash = createHash("sha256").update(canonicalJson(request)).digest("hex") }
    catch (cause) {
      if (cause instanceof RuntimeError) throw cause
      throw new RuntimeError("INVALID_INPUT", "The job request cannot be fingerprinted.", { cause })
    }
    const jobId = operation?.success
      ? `j_${createHash("sha256").update(`${request.kind}:${operation.data}`).digest("hex")}`
      : undefined
    let serialized: string
    try { serialized = JSON.stringify(request) }
    catch (cause) { throw new RuntimeError("INVALID_INPUT", "The job request cannot be serialized.", { cause }) }
    const bytes = new TextEncoder().encode(serialized)
    if (bytes.byteLength > 256 * 1024 * 1024) throw new RuntimeError("INVALID_INPUT", "The captured job exceeds the 256 MiB job limit.")
    if (jobId) {
      await this.jobs.store.initialize()
      checkAbort(signal)
      const lockFile = path.join(this.jobs.store.directory, "jobs", `${jobId}.operation`)
      return withFileLock(lockFile, async () => {
        checkAbort(signal)
        let existing: Awaited<ReturnType<typeof this.jobs.store.read>> | undefined
        try { existing = await this.jobs.store.read(jobId) }
        catch (cause) { if (!(cause instanceof RuntimeError) || cause.code !== "TARGET_NOT_FOUND") throw cause }

        let result: JobStatusResult
        let needsLaunch = false
        if (!existing) {
          await this.writeRequest(jobId, bytes, signal)
          try {
            const created = await this.jobs.enqueueOperation(jobId, requestHash)
            result = created.result
            needsLaunch = created.created
          } catch (cause) {
            let durableRecordExists = false
            try {
              const current = await this.jobs.store.read(jobId)
              durableRecordExists = current.requestHash === requestHash
            } catch {
              // A failed read cannot prove that the queue record was not published.
            }
            if (!durableRecordExists) await this.jobs.store.removeRequest(jobId).catch(() => undefined)
            throw cause
          }
        } else {
          if (existing.requestHash !== requestHash) throw new RuntimeError("CONFLICT", "This job ID already belongs to a different request.")
          result = existing.result
          if (existing.cancelled || !["queued", "running"].includes(result.status)) {
            const interrupted = result.status === "failed" && result.diagnostics.some(item => item.code === "INTERRUPTED")
            if (!interrupted || existing.cancelled) return result
            needsLaunch = true
          } else if (processIsAlive(existing.ownerPid)) {
            return result
          } else {
            needsLaunch = true
          }
          if (needsLaunch) {
            await this.writeRequest(jobId, bytes, signal)
            const recovered = await this.jobs.store.update(jobId, job => {
              if (job.cancelled) throw new RuntimeError("CANCELLED", "The job was cancelled before it could be recovered.")
              if (job.requestHash !== requestHash) throw new RuntimeError("CONFLICT", "This job ID already belongs to a different request.")
              const { progress: _progress, provenance: _provenance, reviewId: _reviewId, ...previous } = job.result
              return { ...job, ownerPid: process.pid, result: { ...previous, status: "queued", artifacts: [], diagnostics: [], canCancel: true, updatedAt: new Date().toISOString() } }
            })
            result = recovered.result
          }
        }
        if (!needsLaunch) return result
        return this.launch(result, bytes, signal, true)
      }, { signal, timeoutMs: 35_000 })
    }

    const result = await this.jobs.enqueue()
    return this.launch(result, bytes, signal)
  }

  private async writeRequest(jobId: string, bytes: Uint8Array, signal?: AbortSignal): Promise<void> {
    const requestFile = path.join(this.jobs.store.directory, "jobs", `${jobId}.request.json`)
    await writeAtomicFile(requestFile, bytes, { overwrite: true, signal })
  }

  private async launch(result: JobStatusResult, bytes: Uint8Array, signal?: AbortSignal, requestReady = false): Promise<JobStatusResult> {
    try {
      if (!requestReady) await this.writeRequest(result.jobId, bytes, signal)
      const extension = import.meta.url.endsWith(".ts") ? ".ts" : ".js"
      // The single-file executable is its own job worker; argv keeps the same shape.
      const standalone = isStandaloneBinary()
      const args = standalone
        ? [this.jobs.store.directory, result.jobId]
        : [fileURLToPath(new URL(`./job-worker${extension}`, import.meta.url)), this.jobs.store.directory, result.jobId]
      const child = spawn(process.execPath, args, {
        detached: true,
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        windowsHide: true,
        ...(standalone ? { env: standaloneWorkerEnvironment("job-worker") } : {}),
      })
      await new Promise<void>((resolve, reject) => {
        let settled = false
        const finish = (error?: Error) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          signal?.removeEventListener("abort", abort)
          child.removeAllListeners()
          if (error) { child.kill(); reject(error) }
          else { child.unref(); child.disconnect(); resolve() }
        }
        const abort = () => finish(new RuntimeError("CANCELLED", "Starting the job was cancelled."))
        const timer = setTimeout(() => finish(new RuntimeError("TIMEOUT", "The job worker could not start.")), 30_000)
        child.once("error", cause => finish(new RuntimeError("CAPABILITY_UNAVAILABLE", "The standalone job worker could not start.", { cause })))
        child.once("exit", code => finish(new RuntimeError("INTERNAL", `The job worker exited before it was ready (${code}).`)))
        child.once("message", async (message: unknown) => {
          if (!message || typeof message !== "object" || !("ready" in message) || message.ready !== result.jobId || !child.pid) { finish(new RuntimeError("INTERNAL", "The job worker returned an invalid startup response.")); return }
          try {
            const pid = child.pid
            await this.jobs.store.update(result.jobId, job => ({ ...job, ownerPid: pid }))
            child.send({ start: result.jobId }, error => finish(error ? new RuntimeError("CAPABILITY_UNAVAILABLE", "The job worker could not receive its start signal.", { cause: error }) : undefined))
          } catch (cause) { finish(new RuntimeError("STORAGE_UNAVAILABLE", "The job worker could not claim its durable job.", { cause })) }
        })
        signal?.addEventListener("abort", abort, { once: true })
        if (signal?.aborted) abort()
      })
      return result
    } catch (cause) {
      await this.jobs.store.update(result.jobId, job => ({ ...job, cancelled: cause instanceof RuntimeError && cause.code === "CANCELLED", result: { ...job.result, status: cause instanceof RuntimeError && cause.code === "CANCELLED" ? "cancelled" : "failed", canCancel: false, diagnostics: [{ code: cause instanceof RuntimeError ? cause.code : "INTERNAL", severity: "error", message: cause instanceof RuntimeError ? cause.message : "The job could not start." }] } }))
      await this.jobs.store.removeRequest(result.jobId)
      throw cause
    }
  }
}

function processIsAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true }
  catch (cause) { return !(cause !== null && typeof cause === "object" && "code" in cause && cause.code === "ESRCH") }
}
