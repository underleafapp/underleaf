// @vitest-environment node
import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RenderArtifact } from "@underleaf/application-core/render"
import { FileJobStore, JobManager, MAX_JOB_ARTIFACT_BYTES } from "./store"

let root: string
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true })
})

async function makeDirectory(): Promise<string> {
  root = await mkdtemp(path.join(tmpdir(), "underleaf-jobs-test-"))
  return root
}

function renderArtifact(): RenderArtifact {
  const bytes = new TextEncoder().encode("%PDF-1.7\nfixture")
  return {
    fileName: "document.pdf",
    mimeType: "application/pdf",
    byteLength: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes,
  }
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

describe("detached job storage", () => {
  it("wakes a waiter as soon as a job running in this process settles", async () => {
    const directory = await makeDirectory()
    const jobs = new JobManager(new FileJobStore(directory))
    const release = deferred()
    const started = await jobs.start(async () => { await release.promise; return { artifacts: [renderArtifact()], diagnostics: [] } })
    const waiting = jobs.wait(started.jobId, { timeoutMs: 10_000 })
    await new Promise(resolve => setTimeout(resolve, 20))
    const releasedAt = Date.now()
    release.resolve()
    const completed = await waiting
    expect(completed.status).toBe("succeeded")
    // The polling fallback sleeps for 100 ms; settling should wake the waiter well before that.
    expect(Date.now() - releasedAt).toBeLessThan(90)
    await jobs.close()
  })

  it("reports a job whose progress could not be saved as failed, not cancelled", async () => {
    const directory = await makeDirectory()
    class ProgressFailingStore extends FileJobStore {
      override async update(...args: Parameters<FileJobStore["update"]>) {
        const [id, update] = args
        return super.update(id, job => {
          const next = update(job)
          if (next.result.progress) throw Object.assign(new Error("EPERM: file in use"), { code: "EPERM" })
          return next
        })
      }
    }
    const jobs = new JobManager(new ProgressFailingStore(directory))
    const started = await jobs.start(async ({ signal, onProgress }) => {
      onProgress?.({ completed: 1, total: 2 })
      await new Promise<void>(resolve => signal?.addEventListener("abort", () => resolve(), { once: true }))
      throw Object.assign(new Error("Document import was cancelled."), { code: "CANCELLED" })
    })
    const settled = await jobs.wait(started.jobId, { timeoutMs: 10_000 })
    expect(settled.status).toBe("failed")
    expect(settled.diagnostics).toEqual([expect.objectContaining({ code: "STORAGE_UNAVAILABLE", message: "The job's progress could not be saved." })])
    await jobs.close()
  })

  it("persists artifact metadata and verifies the bytes on reconnect", async () => {
    const directory = await makeDirectory()
    const store = new FileJobStore(directory)
    const expected = renderArtifact()
    const metadata = await store.artifact(expected)

    const restored = await new FileJobStore(directory).readArtifact(metadata.id)
    expect(restored.metadata).toEqual(metadata)
    expect(Array.from(restored.bytes)).toEqual(Array.from(expected.bytes))
  })

  it("recovers the same durable job for an identical operation and rejects changed captures", async () => {
    const directory = await makeDirectory()
    const jobs = new JobManager(new FileJobStore(directory))
    const jobId = "j_operation-replay"
    const requestHash = "a".repeat(64)
    const first = await jobs.enqueueOperation(jobId, requestHash)
    const retry = await jobs.enqueueOperation(jobId, requestHash)

    expect(first.created).toBe(true)
    expect(retry.created).toBe(false)
    expect(retry.result).toEqual(first.result)
    await expect(jobs.enqueueOperation(jobId, "b".repeat(64))).rejects.toMatchObject({ code: "CONFLICT" })
  })

  it("rejects malformed, mismatched, and over-limit artifact metadata", async () => {
    const directory = await makeDirectory()
    const store = new FileJobStore(directory)
    await expect(store.readArtifact("../outside")).rejects.toMatchObject({ code: "INVALID_INPUT" })

    const artifacts = path.join(directory, "artifacts")
    const id = "oversized-artifact"
    await mkdir(artifacts, { recursive: true })
    await writeFile(path.join(artifacts, `${id}.json`), JSON.stringify({
      id,
      name: "huge.pdf",
      mimeType: "application/pdf",
      byteLength: MAX_JOB_ARTIFACT_BYTES + 1,
      sha256: "a".repeat(64),
    }))
    await expect(store.readArtifact(id)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" })

    const mismatchedId = "mismatched-artifact"
    await writeFile(path.join(artifacts, `${mismatchedId}.json`), JSON.stringify({
      id: "another-artifact",
      name: "document.pdf",
      mimeType: "application/pdf",
      byteLength: 10,
      sha256: "b".repeat(64),
    }))
    await expect(store.readArtifact(mismatchedId)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" })
  })

  it("keeps cancellation authoritative across a reconnect and an artifact-write race", async () => {
    const directory = await makeDirectory()
    const artifactStarted = deferred()
    const finishArtifact = deferred()
    class PausingArtifactStore extends FileJobStore {
      override async artifact(artifact: RenderArtifact) {
        artifactStarted.resolve()
        await finishArtifact.promise
        return super.artifact(artifact)
      }
    }

    const manager = new JobManager(new PausingArtifactStore(directory))
    const started = await manager.start(async () => ({ artifacts: [renderArtifact()], diagnostics: [] }))
    await artifactStarted.promise

    const reconnected = new JobManager(new FileJobStore(directory))
    expect((await reconnected.status(started.jobId)).status).toBe("running")
    await reconnected.cancel(started.jobId)
    finishArtifact.resolve()

    const completed = await manager.wait(started.jobId, { timeoutMs: 3_000 })
    expect(completed.status).toBe("cancelled")
    expect(completed.artifacts).toEqual([])
    expect(await readdir(path.join(directory, "artifacts")).catch(() => [])).toEqual([])
  })
})
