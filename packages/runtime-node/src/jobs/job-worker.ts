import path from "node:path"
import { FileJobStore, JobManager } from "./store"
import { JOB_REQUEST_SCHEMA, type JobRequest } from "./requests"
import { readBoundedFile } from "../files/io"
import { createNodeRenderService } from "../render/service"
import { createNodeImportService } from "../import/service"
import { FileImportReviewStore } from "../import/review-store"
import { withFileLock } from "../files/lock"

async function main(): Promise<void> {
  const [directory, id] = process.argv.slice(2)
  if (!directory || !id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error("Invalid worker job identity")
  const store = new FileJobStore(directory), jobs = new JobManager(store)
  const requestFile = path.join(directory, "jobs", `${id}.request.json`)
  try {
    const request = JOB_REQUEST_SCHEMA.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedFile(requestFile, 256 * 1024 * 1024))))
    if (path.resolve(request.directory) !== path.resolve(directory)) throw new Error("Worker state directory differs from its job")
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Worker startup acknowledgement timed out")), 30_000)
      process.once("message", (message: unknown) => {
        clearTimeout(timeout)
        if (!message || typeof message !== "object" || !("start" in message) || message.start !== id) reject(new Error("Invalid worker startup acknowledgement"))
        else resolve()
      })
      if (!process.send) reject(new Error("Worker requires an IPC startup channel"))
      else process.send({ ready: id })
    })
    await withFileLock(path.join(directory, "jobs", `${id}.execution`), () => jobs.execute(id, context => execute(request, context)), { timeoutMs: 1000 })
  } finally {
    // Requests can contain captured documents and assets. Once this worker has
    // read them, they are no longer needed for recovery and must be removed on
    // both success and failure.
    await store.removeRequest(id)
  }
}

async function execute(request: JobRequest, context: Parameters<import("./store").JobWork>[0]): Promise<Awaited<ReturnType<import("./store").JobWork>>> {
  if (request.kind === "render") {
    const service = createNodeRenderService({ fontDirectory: request.fontDirectory, chromiumExecutablePath: request.chromiumExecutablePath })
    try {
      const result = await service.render({ target: request.target, format: request.format, options: request.options, pages: request.pages, ppi: request.ppi, capture: { document: request.document, revision: request.revision, assets: request.assets.map(asset => ({ ...asset, bytes: Uint8Array.from(Buffer.from(asset.bytes, "base64")) })) } }, context)
      return {
        artifacts: [result.artifact],
        diagnostics: [...result.diagnostics],
        provenance: { ...result.provenance, assets: result.provenance.assets.map(asset => ({ ...asset })) },
      }
    } finally { await service.close() }
  }
  const service = createNodeImportService({ reviews: new FileImportReviewStore(request.directory), principalId: () => request.principalId, commit: async () => { throw new Error("An import worker cannot commit a review") } })
  try {
    const review = await service.preview({ source: { fileName: request.fileName, mimeType: request.mimeType, bytes: Uint8Array.from(Buffer.from(request.bytes, "base64")) }, target: request.target, destination: request.destination, options: request.options }, context)
    return { artifacts: [], diagnostics: [...review.diagnostics], reviewId: review.reviewId }
  } finally { await service.close() }
}

void main().catch(() => { process.exitCode = 1 })
