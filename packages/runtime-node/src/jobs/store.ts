import path from "node:path"
import { mkdir, rm } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import { ARTIFACT_HANDLE_SCHEMA, JOB_STATUS_RESULT_SCHEMA, type JobStatusResult, type ArtifactHandle } from "@underleaf/contracts/agent/jobs"
import type { OperationContext, RenderArtifact } from "@underleaf/application-core/render"
import { fileDigest, readBoundedFile, writeAtomicFile, publishFileUnderLock } from "../files/io"
import { withFileLock } from "../files/lock"
import { RuntimeError, checkAbort, hasErrorCode } from "../errors"

const storedJobSchema = z.object({
  version: z.literal(1),
  ownerPid: z.number().int().positive(),
  cancelled: z.boolean(),
  requestHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  result: JOB_STATUS_RESULT_SCHEMA,
}).strict()
type StoredJob = z.infer<typeof storedJobSchema>
export const MAX_JOB_ARTIFACT_BYTES = 256 * 1024 * 1024
const MAX_ARTIFACT_METADATA_BYTES = 64 * 1024
export type JobWork = (context: OperationContext) => Promise<{
  artifacts: readonly RenderArtifact[]
  diagnostics: JobStatusResult["diagnostics"]
  provenance?: JobStatusResult["provenance"]
  reviewId?: string
}>
function handle(input: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(input)) throw new RuntimeError("INVALID_INPUT", "Invalid job or artifact handle.")
  return input
}

export class FileJobStore {
  constructor(readonly directory: string) {}
  async initialize(): Promise<void> {
    try { await mkdir(path.join(this.directory, "jobs"), { recursive: true, mode: 0o700 }) }
    catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "The private jobs directory could not be initialized.", { cause }) }
  }
  private file(id: string) { return path.join(this.directory, "jobs", `${handle(id)}.json`) }
  async read(id: string): Promise<StoredJob> {
    const file = this.file(id)
    try {
      const value = storedJobSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedFile(file, 1_000_000))))
      if (value.result.jobId !== id) throw new RuntimeError("STORAGE_UNAVAILABLE", "The stored job identity is invalid.")
      return value
    }
    catch (cause) { throw new RuntimeError(hasErrorCode(cause, "ENOENT") ? "TARGET_NOT_FOUND" : "STORAGE_UNAVAILABLE", "The requested job could not be read.", { cause }) }
  }
  async create(job: StoredJob): Promise<void> {
    const value = storedJobSchema.parse(job)
    await this.initialize()
    await writeAtomicFile(this.file(value.result.jobId), new TextEncoder().encode(JSON.stringify(value)))
  }
  async update(id: string, update: (job: StoredJob) => StoredJob): Promise<StoredJob> {
    return withFileLock(this.file(id), async () => {
      const value = storedJobSchema.parse(update(await this.read(id)))
      await publishFileUnderLock(this.file(id), new TextEncoder().encode(JSON.stringify(value)), { overwrite: true })
      return value
    })
  }
  async artifact(artifact: RenderArtifact): Promise<ArtifactHandle> {
    if (artifact.bytes.byteLength > MAX_JOB_ARTIFACT_BYTES) throw new RuntimeError("INVALID_INPUT", "The generated artifact exceeds the 256 MiB limit.")
    if (fileDigest(artifact.bytes) !== artifact.sha256 || artifact.bytes.byteLength !== artifact.byteLength) throw new RuntimeError("DOCUMENT_INVALID", "Generated artifact metadata does not match its bytes.")
    const id = randomUUID()
    const metadata = ARTIFACT_HANDLE_SCHEMA.parse({ id, name: artifact.fileName, mimeType: artifact.mimeType, byteLength: artifact.byteLength, sha256: artifact.sha256 })
    const binaryFile = path.join(this.directory, "artifacts", `${id}.bin`)
    const metadataFile = path.join(this.directory, "artifacts", `${id}.json`)
    try {
      await writeAtomicFile(binaryFile, artifact.bytes)
      await writeAtomicFile(metadataFile, new TextEncoder().encode(JSON.stringify(metadata)))
      return metadata
    } catch (cause) {
      await Promise.all([rm(binaryFile, { force: true }), rm(metadataFile, { force: true })]).catch(() => undefined)
      if (cause instanceof RuntimeError) throw cause
      throw new RuntimeError("STORAGE_UNAVAILABLE", "The generated artifact could not be saved.", { cause })
    }
  }
  async readArtifact(id: string): Promise<{ metadata: ArtifactHandle; bytes: Uint8Array }> {
    const artifactId = handle(id)
    try {
      const metadataBytes = await readBoundedFile(path.join(this.directory, "artifacts", `${artifactId}.json`), MAX_ARTIFACT_METADATA_BYTES)
      const metadata = ARTIFACT_HANDLE_SCHEMA.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(metadataBytes)))
      if (metadata.id !== artifactId || metadata.byteLength > MAX_JOB_ARTIFACT_BYTES) {
        throw new RuntimeError("STORAGE_UNAVAILABLE", "The stored artifact metadata is invalid.")
      }
      const bytes = await readBoundedFile(path.join(this.directory, "artifacts", `${artifactId}.bin`), MAX_JOB_ARTIFACT_BYTES)
      if (fileDigest(bytes) !== metadata.sha256 || bytes.byteLength !== metadata.byteLength) throw new RuntimeError("STORAGE_UNAVAILABLE", "The stored artifact is damaged.")
      return { metadata, bytes }
    } catch (cause) {
      if (cause instanceof RuntimeError && cause.code === "STORAGE_UNAVAILABLE") throw cause
      if (hasErrorCode(cause, "ENOENT")) throw new RuntimeError("TARGET_NOT_FOUND", "The requested artifact could not be found.", { cause })
      throw new RuntimeError("STORAGE_UNAVAILABLE", "The requested artifact could not be read.", { cause })
    }
  }
  async deleteArtifact(id: string): Promise<void> {
    const artifactId = handle(id)
    await Promise.all([
      rm(path.join(this.directory, "artifacts", `${artifactId}.bin`), { force: true }),
      rm(path.join(this.directory, "artifacts", `${artifactId}.json`), { force: true }),
    ])
  }
  async removeRequest(id: string): Promise<void> {
    try { await rm(path.join(this.directory, "jobs", `${handle(id)}.request.json`), { force: true }) }
    catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "The private job request could not be removed.", { cause }) }
  }
}

export class JobManager {
  private readonly tasks = new Map<string, Promise<void>>()
  constructor(readonly store: FileJobStore) {}
  private async createJob(jobId: string, requestHash?: string): Promise<JobStatusResult> {
    const now = new Date().toISOString()
    const result: JobStatusResult = { jobId: handle(jobId), status: "queued", diagnostics: [], artifacts: [], createdAt: now, updatedAt: now, canCancel: true }
    await this.store.initialize()
    await this.store.create({ version: 1, ownerPid: process.pid, cancelled: false, ...(requestHash ? { requestHash } : {}), result })
    return result
  }
  async enqueue(): Promise<JobStatusResult> { return this.createJob(randomUUID()) }
  async enqueueOperation(jobId: string, requestHash: string): Promise<{ result: JobStatusResult; created: boolean }> {
    handle(jobId)
    if (!/^[a-f0-9]{64}$/.test(requestHash)) throw new RuntimeError("INVALID_INPUT", "Invalid durable job request hash.")
    try {
      return { result: await this.createJob(jobId, requestHash), created: true }
    } catch (cause) {
      if (!hasErrorCode(cause, "CONFLICT")) throw cause
      const existing = await this.store.read(jobId)
      if (existing.requestHash !== requestHash) throw new RuntimeError("CONFLICT", "This job ID already belongs to a different request.")
      return { result: existing.result, created: false }
    }
  }
  async start(work: JobWork): Promise<JobStatusResult> {
    const result = await this.enqueue()
    const task = this.run(result.jobId, work)
    this.tasks.set(result.jobId, task)
    void task.finally(() => this.tasks.delete(result.jobId)).catch(() => undefined)
    return result
  }
  async execute(id: string, work: JobWork): Promise<void> { await this.run(id, work) }
  private async run(id: string, work: JobWork): Promise<void> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    let progressWrites: Promise<void> = Promise.resolve()
    let progressError: unknown
    let cancellationReadError: unknown
    const artifacts: ArtifactHandle[] = []
    const checkCancellation = async () => {
      try {
        if ((await this.store.read(id)).cancelled) controller.abort()
      } catch (cause) {
        cancellationReadError = cause
        controller.abort(cause)
      }
      if (!stopped) timer = setTimeout(() => { void checkCancellation() }, 250)
    }
    try {
      await checkCancellation()
      if (cancellationReadError) throw new RuntimeError("STORAGE_UNAVAILABLE", "The job cancellation state could not be read.", { cause: cancellationReadError })
      checkAbort(controller.signal)
      await this.store.update(id, job => {
        if (job.cancelled) throw new RuntimeError("CANCELLED", "The job was cancelled before it started.")
        if (job.result.status !== "queued") throw new RuntimeError("CONFLICT", "The job is no longer queued.")
        return { ...job, ownerPid: process.pid, result: { ...job.result, status: "running", updatedAt: new Date().toISOString() } }
      })
      const output = await work({ signal: controller.signal, onProgress: progress => {
        progressWrites = progressWrites.then(async () => {
          if (stopped) return
          await this.store.update(id, job => {
            if (job.result.status !== "running") return job
            return { ...job, result: { ...job.result, progress, updatedAt: new Date().toISOString() } }
          })
        }).catch(cause => { progressError = cause; controller.abort(cause) })
      } })
      await progressWrites
      if (progressError) throw progressError
      if (cancellationReadError) throw new RuntimeError("STORAGE_UNAVAILABLE", "The job cancellation state could not be read.", { cause: cancellationReadError })
      checkAbort(controller.signal)
      for (const artifact of output.artifacts) { checkAbort(controller.signal); artifacts.push(await this.store.artifact(artifact)) }
      if (cancellationReadError) throw new RuntimeError("STORAGE_UNAVAILABLE", "The job cancellation state could not be read.", { cause: cancellationReadError })
      checkAbort(controller.signal)
      await this.store.update(id, job => {
        if (job.cancelled) throw new RuntimeError("CANCELLED", "The job was cancelled before it completed.")
        if (job.result.status !== "running") throw new RuntimeError("CONFLICT", "The job is no longer running.")
        return { ...job, result: { ...job.result, status: "succeeded", artifacts, diagnostics: output.diagnostics, canCancel: false, updatedAt: new Date().toISOString(), ...(output.provenance ? { provenance: output.provenance } : {}), ...(output.reviewId ? { reviewId: output.reviewId } : {}) } }
      })
    } catch (cause) {
      const cleanup = await Promise.allSettled(artifacts.map(artifact => this.store.deleteArtifact(artifact.id)))
      const cleanupFailed = cleanup.some(result => result.status === "rejected")
      // Only a recorded cancellation counts: an abort caused by a storage failure
      // (reading the cancel flag, writing progress) is a failure, not a cancel.
      const cancelled = !cancellationReadError && !progressError && (controller.signal.aborted || hasErrorCode(cause, "CANCELLED"))
      const error = cancellationReadError
        ? new RuntimeError("STORAGE_UNAVAILABLE", "The job cancellation state could not be read.", { cause: cancellationReadError })
        : progressError
          ? new RuntimeError("STORAGE_UNAVAILABLE", "The job's progress could not be saved.", { cause: progressError })
          : cleanupFailed
            ? new RuntimeError("STORAGE_UNAVAILABLE", "The cancelled job's temporary artifacts could not be removed.")
            : cause
      await this.store.update(id, job => {
        if (!["queued", "running"].includes(job.result.status)) return job
        return { ...job, result: { ...job.result, status: cancelled && !cleanupFailed ? "cancelled" : "failed", artifacts: [], canCancel: false, updatedAt: new Date().toISOString(), diagnostics: [{ code: error instanceof RuntimeError ? error.code : "INTERNAL", severity: "error", message: error instanceof RuntimeError ? error.message : "The job could not complete." }] } }
      })
    } finally { stopped = true; if (timer) clearTimeout(timer) }
  }
  async status(id: string): Promise<JobStatusResult> {
    let job = await this.store.read(id)
    if (["queued", "running"].includes(job.result.status)) {
      try { process.kill(job.ownerPid, 0) }
      catch (error) {
        if (!hasErrorCode(error, "ESRCH")) throw error
        job = await this.store.update(id, current => {
          if (!["queued", "running"].includes(current.result.status)) return current
          const cancelled = current.cancelled
          return {
            ...current,
            result: {
              ...current.result,
              status: cancelled ? "cancelled" : "failed",
              canCancel: false,
              updatedAt: new Date().toISOString(),
              diagnostics: cancelled ? [] : [{ code: "INTERRUPTED", severity: "error", message: "The process stopped before this job completed. Start a new job." }],
            },
          }
        })
        if (job.result.status === "failed" || job.result.status === "cancelled") await this.store.removeRequest(id)
      }
    }
    return job.result
  }
  async cancel(id: string): Promise<JobStatusResult> {
    const job = await this.store.update(id, current => current.result.canCancel ? { ...current, cancelled: true } : current)
    return job.result
  }
  async wait(id: string, options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<JobStatusResult> {
    const timeout = options.timeoutMs ?? 30 * 60_000
    if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 24 * 60 * 60_000) throw new RuntimeError("INVALID_INPUT", "Choose a job wait timeout up to 24 hours.")
    const deadline = Date.now() + timeout
    for (;;) {
      checkAbort(options.signal)
      const current = await this.status(id)
      if (!["queued", "running"].includes(current.status)) return current
      if (Date.now() >= deadline) throw new RuntimeError("TIMEOUT", "The job is still running. Use its ID to check status or cancel it.", { details: { jobId: id } })
      await new Promise<void>((resolve, reject) => {
        const abort = () => { clearTimeout(timer); options.signal?.removeEventListener("abort", abort); reject(new RuntimeError("CANCELLED", "Waiting for the job was cancelled. The job can still be checked by ID.")) }
        const timer = setTimeout(() => { options.signal?.removeEventListener("abort", abort); resolve() }, Math.min(100, deadline - Date.now()))
        // A job running in this process wakes its waiter as soon as it settles.
        this.tasks.get(id)?.then(() => { clearTimeout(timer); options.signal?.removeEventListener("abort", abort); resolve() }, () => undefined)
        options.signal?.addEventListener("abort", abort, { once: true })
        if (options.signal?.aborted) abort()
      })
    }
  }
  async close(): Promise<void> { await Promise.allSettled([...this.tasks.values()]) }
}
