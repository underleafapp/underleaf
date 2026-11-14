import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import type { JobStatusResult } from "@underleaf/contracts/agent/jobs"
import { createNodeRuntime, type NodeRuntime } from "./runtime"
import { AuthService } from "./auth/service"
import { ProfileStore } from "./auth/profiles"
import { DetachedJobRunner } from "./jobs/detached"

let root: string
let runtime: NodeRuntime | undefined
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "underleaf-runtime-"))
  const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({ version: 2, schemaRevision: 2, id: "native", title: "Local", content: [{ id: "p", type: "p", children: [{ text: "Preserved" }] }], createdAt: "2026-10-11", updatedAt: "2026-10-11" })
  await writeFile(path.join(root, "document.underleaf"), JSON.stringify(document))
})
afterEach(async () => { await runtime?.close(); runtime = undefined; await rm(root, { recursive: true, force: true }); vi.restoreAllMocks() })

it("keeps local document operations available when the diagram helper is damaged", async () => {
  runtime = await createNodeRuntime({ projectRoot: root, stateDirectory: path.join(root, "state"), chromiumExecutablePath: path.join(root, "missing-chromium") })
  const capture = await runtime.documents.capture({ kind: "local", path: "document.underleaf" })
  expect(capture.document.title).toBe("Local")
  const edited = await runtime.documents.rename({ target: capture.target, expectedRevision: { fileDigest: capture.fileDigest! }, title: "Renamed", operationId: "rename-without-chromium" }, runtime.actor)
  expect(edited.ok).toBe(true)
  expect((await runtime.documents.capture(capture.target)).document.title).toBe("Renamed")
})

it("rejects deterministic render failures before reserving DOCX quota", async () => {
  const auth = new AuthService({ profiles: new ProfileStore(path.join(root, "state")) })
  const reserve = vi.spyOn(auth, "request")
  runtime = await createNodeRuntime({ projectRoot: root, stateDirectory: path.join(root, "state"), fontDirectory: path.join(root, "missing-fonts"), auth })
  const target = { kind: "local" as const, path: "document.underleaf" }
  await expect(runtime.render.start({ target, format: "docx", operationId: "invalid-options", options: { unknown: true } })).rejects.toMatchObject({ code: "INVALID_INPUT" })
  await expect(runtime.render.start({ target, format: "docx", operationId: "   " })).rejects.toMatchObject({ code: "INVALID_INPUT" })
  await expect(runtime.render.start({ target, format: "docx", operationId: "invalid-pages", pages: [1, 1] })).rejects.toMatchObject({ code: "INVALID_INPUT" })
  await expect(runtime.render.start({ target, format: "docx", operationId: "invalid-ppi", ppi: 601 })).rejects.toMatchObject({ code: "INVALID_INPUT" })

  const chartDocument = UNDERLEAF_DOCUMENT_SCHEMA.parse({ version: 2, schemaRevision: 2, id: "native", title: "Local", content: [
    { id: "chart", type: "barchart", labels: ["Q1"], datasets: [{ label: "Net", data: [4] }], children: [{ text: "" }] },
  ], createdAt: "2026-10-11", updatedAt: "2026-10-11" })
  await writeFile(path.join(root, "document.underleaf"), JSON.stringify(chartDocument))
  await expect(runtime.render.start({ target, format: "docx", operationId: "missing-chart-fonts" })).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" })
  expect(reserve).not.toHaveBeenCalled()
})

it("starts text-only renders without resolving configured fonts or Chromium", async () => {
  runtime = await createNodeRuntime({
    projectRoot: root,
    stateDirectory: path.join(root, "state"),
    fontDirectory: path.join(root, "missing-fonts"),
    chromiumExecutablePath: path.join(root, "missing-chromium"),
  })
  const queuedJob: JobStatusResult = {
    jobId: "job-without-worker",
    status: "queued",
    diagnostics: [],
    artifacts: [],
    createdAt: "2026-10-11T00:00:00.000Z",
    updatedAt: "2026-10-11T00:00:00.000Z",
    canCancel: true,
  }
  const start = vi.spyOn(DetachedJobRunner.prototype, "start").mockResolvedValue(queuedJob)
  const target = { kind: "local" as const, path: "document.underleaf" }
  const queued = await runtime.render.start({ target, format: "markdown" })
  expect(queued.status).toBe("queued")
  expect(start).toHaveBeenCalledOnce()
  const jobRequest = start.mock.calls[0]?.[0]
  expect(jobRequest).toMatchObject({ kind: "render", format: "markdown", fontDirectory: path.join(root, "missing-fonts") })
  expect(jobRequest?.chromiumExecutablePath).toBeUndefined()
})

it("runs an attached render in this process and still records a durable job", async () => {
  runtime = await createNodeRuntime({ projectRoot: root, stateDirectory: path.join(root, "state") })
  const detached = vi.spyOn(DetachedJobRunner.prototype, "start")
  const target = { kind: "local" as const, path: "document.underleaf" }
  const started = await runtime.render.start({ target, format: "markdown" }, { attached: true })
  const completed = await runtime.jobs.wait({ jobId: started.jobId, timeoutMs: 30_000 })

  expect(detached).not.toHaveBeenCalled()
  expect(completed.status).toBe("succeeded")
  expect(await runtime.jobs.status({ jobId: started.jobId })).toMatchObject({ status: "succeeded" })
  const artifact = await runtime.jobs.artifact({ artifactId: completed.artifacts[0]!.id })
  expect(artifact.artifact.byteLength).toBeGreaterThan(0)
})

it("keeps operation-ID renders on the detached worker even when attached", async () => {
  runtime = await createNodeRuntime({ projectRoot: root, stateDirectory: path.join(root, "state") })
  const queuedJob: JobStatusResult = { jobId: "replayable", status: "queued", diagnostics: [], artifacts: [], createdAt: "2026-10-11T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z", canCancel: true }
  const detached = vi.spyOn(DetachedJobRunner.prototype, "start").mockResolvedValue(queuedJob)
  await runtime.render.start({ target: { kind: "local", path: "document.underleaf" }, format: "markdown", operationId: "replay-me" }, { attached: true })
  expect(detached).toHaveBeenCalledOnce()
  expect(detached.mock.calls[0]?.[2]).toBe("replay-me")
})

it("still resolves Chromium before queueing a render that contains a Mermaid diagram", async () => {
  const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({ version: 2, schemaRevision: 2, id: "native", title: "Diagram", content: [
    { id: "diagram", type: "mermaid", source: "flowchart LR\n A --> B", children: [{ text: "" }] },
  ], createdAt: "2026-10-11", updatedAt: "2026-10-11" })
  await writeFile(path.join(root, "document.underleaf"), JSON.stringify(document))
  runtime = await createNodeRuntime({
    projectRoot: root,
    stateDirectory: path.join(root, "state"),
    chromiumExecutablePath: path.join(root, "missing-chromium"),
  })
  await expect(runtime.render.start({ target: { kind: "local", path: "document.underleaf" }, format: "pdf" })).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" })
  await expect(readdir(path.join(root, "state", "jobs"))).rejects.toMatchObject({ code: "ENOENT" })
})

it("rejects malformed import scope and options before creating a detached job", async () => {
  runtime = await createNodeRuntime({ projectRoot: root, stateDirectory: path.join(root, "state") })
  const source = { fileName: "note.md", mimeType: "text/markdown", bytes: new TextEncoder().encode("# Note") }
  await expect(runtime.imports.start({ source, target: { kind: "other" } as never })).rejects.toMatchObject({ code: "INVALID_INPUT" })
  await expect(runtime.imports.start({ source, destination: { kind: "local", path: " " } })).rejects.toMatchObject({ code: "INVALID_INPUT" })
  await expect(runtime.imports.start({ source, options: { unknown: true } })).rejects.toMatchObject({ code: "INVALID_INPUT" })
  await expect(runtime.imports.start({
    source,
    target: { kind: "local", path: "document.underleaf" },
    destination: { kind: "local", path: "new.underleaf" },
  })).rejects.toMatchObject({ code: "INVALID_INPUT" })
  await expect(readdir(path.join(root, "state", "jobs"))).rejects.toMatchObject({ code: "ENOENT" })
})
