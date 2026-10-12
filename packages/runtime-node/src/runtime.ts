import path from "node:path"
import { randomUUID } from "node:crypto"
import { fileURLToPath } from "node:url"
import { access, lstat, readFile, stat } from "node:fs/promises"
import { constants } from "node:fs"
import { z } from "zod"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import type { AiServicePort } from "@underleaf/application-core/runtime-workflows"
import { createDocumentOperationService } from "@underleaf/application-core/operations"
import { createDocumentLifecycleService } from "@underleaf/application-core/lifecycle"
import { createBoundedDocumentReader } from "@underleaf/application-core/read"
import { OPERATION_ENVELOPE_SCHEMA } from "@underleaf/contracts/agent/operations"
import { digest } from "@underleaf/document-core/digest"
import { AuthService } from "./auth/service"
import { ProfileStore, defaultConfigDirectory } from "./auth/profiles"
import { createAuthRuntime } from "./auth/runtime"
import { CloudDocuments } from "./cloud/documents"
import { CloudLifecycle } from "./cloud/lifecycle"
import { LocalDocumentRepository } from "./documents/local-repository"
import { LocalLifecycle } from "./documents/local-lifecycle"
import { createRoutingRepository, createRoutingLifecycle } from "./documents/routing"
import { AssetService } from "./assets/service"
import { captureDocumentAssets } from "./assets/capture"
import { TemplateService } from "./templates/service"
import { HistoryService } from "./history/service"
import { SyncService } from "./sync/service"
import { createNodeAiService } from "./ai/service"
import { FileImportReviewStore } from "./import/review-store"
import { createImportCommit } from "./import/commit"
import { FileJobStore, JobManager } from "./jobs/store"
import { DetachedJobRunner } from "./jobs/detached"
import { readBinding } from "./sync/journal"
import { validateImportSource } from "./import/source"
import { createDiscovery } from "./discovery"
import { AccountService } from "./account/service"
import { RuntimeError, checkAbort, hasErrorCode } from "./errors"
import { reserveDocxExport } from "./render/entitlements"
import { validateRenderOptions } from "./render/options"
import { writeAtomicFile } from "./files/io"
import { resolveProjectPath } from "./files/paths"

export interface NodeRuntimeOptions {
  projectRoot?: string
  stateDirectory?: string
  source?: "cli" | "mcp"
  fontDirectory?: string
  chromiumExecutablePath?: string
  auth?: AuthService
  ai?: AiServicePort
}
export interface NodeRuntime extends UnderleafAgentRuntime { close(): Promise<void> }

const installationSchema = z.object({
  version: z.literal(1),
  target: z.string().trim().min(1).max(100),
  nodeVersion: z.string().trim().min(1).max(100),
  chromium: z.string().trim().min(1).max(4096),
}).strict()

async function chromiumExecutable(configured?: string): Promise<string | undefined> {
  const runtimeDirectory = path.dirname(fileURLToPath(import.meta.url))
  let executable: string
  if (configured !== undefined) {
    if (!path.isAbsolute(configured)) throw new RuntimeError("INVALID_INPUT", "chromiumExecutablePath must be absolute.")
    executable = path.resolve(configured)
  } else {
    let raw: string
    try { raw = await readFile(path.join(runtimeDirectory, "installation.json"), "utf8") }
    catch (cause) {
      if (hasErrorCode(cause, "ENOENT")) return undefined
      throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The runtime installation metadata could not be read.", { cause })
    }
    let value: unknown
    try { value = JSON.parse(raw) }
    catch (cause) { throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The runtime installation metadata is malformed.", { cause }) }
    const parsed = installationSchema.safeParse(value)
    if (!parsed.success) throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The runtime installation metadata is unsupported.", { details: { issues: parsed.error.issues } })
    if (path.isAbsolute(parsed.data.chromium) || parsed.data.chromium.split(/[\\/]+/).some(part => part === "..")) {
      throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The bundled Chromium path is invalid.")
    }
    executable = path.resolve(runtimeDirectory, parsed.data.chromium)
    const relative = path.relative(runtimeDirectory, executable)
    if (!relative || relative.startsWith(`..${path.sep}`) || relative === "..") throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The bundled Chromium path escapes the installation directory.")
  }
  try {
    const metadata = await lstat(executable)
    if (!metadata.isFile() || metadata.isSymbolicLink()) throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The Chromium executable is not a regular file.")
    await access(executable, constants.X_OK)
  } catch (cause) {
    if (cause instanceof RuntimeError) throw cause
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The Chromium executable is missing or cannot be launched.", { cause })
  }
  return executable
}

async function fontDirectory(configured?: string): Promise<string> {
  const candidates = configured ? [path.resolve(configured)] : [fileURLToPath(new URL("./assets/fonts/", import.meta.url)), fileURLToPath(new URL("../../../public/fonts/", import.meta.url))]
  for (const candidate of candidates) {
    try { if ((await stat(candidate)).isDirectory()) { await access(candidate, constants.R_OK); return candidate } }
    catch { /* Try the next installation layout. */ }
  }
  throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Bundled fonts are missing. Repair the Underleaf installation or set its font directory.")
}

/** CLI and MCP share this composition root; platform details stay behind its typed ports. */
export async function createNodeRuntime(options: NodeRuntimeOptions): Promise<NodeRuntime> {
  const root = path.resolve(options.projectRoot ?? process.cwd())
  const directory = path.resolve(options.stateDirectory ?? defaultConfigDirectory())
  const actor = { source: options.source ?? "cli" } as const
  let chromium: Promise<string | undefined> | undefined
  const getChromium = () => chromium ??= chromiumExecutable(options.chromiumExecutablePath)
  const auth = options.auth ?? new AuthService({ profiles: new ProfileStore(directory) })
  const cloud = new CloudDocuments(auth), local = new LocalDocumentRepository(root), localLifecycle = new LocalLifecycle(root)
  const repository = createRoutingRepository(local, cloud)
  const localOperations = createDocumentOperationService({ repository })
  const operations: UnderleafAgentRuntime["operations"] = {
    async apply(raw, operationActor, signal) {
      const parsed = OPERATION_ENVELOPE_SCHEMA.safeParse(raw)
      if (parsed.success && parsed.data.target.kind === "cloud") return cloud.apply(parsed.data, signal)
      return localOperations.apply(raw, operationActor, signal)
    },
    async receipt(request, signal) {
      const receipt = await repository.findMutationReceipt(request.target, request.operationId, signal)
      if (receipt || request.target.kind !== "local") return receipt
      return localLifecycle.findMutationReceipt(request.target, request.operationId, signal)
    },
  }
  const lifecycle = createDocumentLifecycleService(createRoutingLifecycle(localLifecycle, new CloudLifecycle(auth)))
  const reader = createBoundedDocumentReader(repository)
  const store = new FileJobStore(directory), jobs = new JobManager(store)
  const detachedJobs = new DetachedJobRunner(jobs)
  const capture: UnderleafAgentRuntime["documents"]["capture"] = async (target, signal) => {
    checkAbort(signal)
    const read = await repository.read(target, undefined, signal)
    if (read.kind === "version-not-visible") throw new RuntimeError("VERSION_NOT_YET_VISIBLE", "The committed document is not visible yet. Retry its read.", { retryable: true })
    if (read.kind !== "found") throw new RuntimeError("TARGET_NOT_FOUND", "The selected document does not exist.")
    return read.snapshot
  }
  let renderer: Promise<import("./render/service").NodeRenderService> | undefined
  let importer: Promise<import("./import/service").NodeImportService> | undefined
  const renderService = () => renderer ??= (async () => (await import("./render/service")).createNodeRenderService({ fontDirectory: await fontDirectory(options.fontDirectory), chromiumExecutablePath: await getChromium() }))()
  const principalId: NonNullable<import("./import/service").NodeImportServiceOptions["principalId"]> = async scope => {
    const profile = scope.target?.kind === "cloud" ? scope.target.profile : scope.destination?.kind === "cloud" ? scope.destination.profile : undefined
    if (!profile) return `local:${root}`
    const status = await auth.status(profile)
    if (!status.connected || !status.user) throw new RuntimeError("AUTH_REQUIRED", "Sign in before reviewing or committing cloud imports.")
    return status.user.id
  }
  const captureAssets = async (document: import("@underleaf/document-core/schema").UnderleafDocument, target: import("@underleaf/contracts/agent/targets").DocumentTarget, signal?: AbortSignal) => {
    let ownedAssetProfile: string | undefined
    if (target.kind === "local") {
      const file = await resolveProjectPath(root, target.path)
      const binding = await readBinding(file)
      if (binding) {
        const status = await auth.status(binding.cloudTarget.profile)
        if (status.connected && status.user?.id !== binding.principalId) throw new RuntimeError("FORBIDDEN", "The document's cloud images belong to a different connected account.")
        const profile = await auth.profiles.get(binding.cloudTarget.profile)
        if (profile.apiUrl !== binding.apiOrigin) throw new RuntimeError("FORBIDDEN", "The document's cloud images belong to a different server.")
        ownedAssetProfile = binding.cloudTarget.profile
      }
    }
    return captureDocumentAssets(document, target, { root, auth, signal, ownedAssetProfile })
  }
  const importService = () => importer ??= (async () => (await import("./import/service")).createNodeImportService({
    reviews: new FileImportReviewStore(directory), commit: createImportCommit(operations, lifecycle, localLifecycle, actor), principalId,
  }))()
  const ai = options.ai ?? createNodeAiService({
    auth,
    cloud,
    operations,
    capture,
    captureAssets,
    render: renderService,
    stateDirectory: directory,
  })
  return {
    actor, discovery: createDiscovery(), auth: createAuthRuntime(auth),
    documents: { ...lifecycle, read: reader.read, capture, async link(target, signal) {
      await capture(target, signal)
      if (target.kind === "local") return { target, path: await resolveProjectPath(root, target.path) }
      if (target.kind !== "cloud") throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Choose a cloud document or local file.")
      const profile = await auth.profiles.get(target.profile)
      const url = new URL("/new", profile.apiUrl)
      url.searchParams.set("draft", target.documentId)
      return { target, webUrl: url.href }
    } }, operations,
    render: {
      async start(request, context) {
        validateRenderOptions(request.format, request.options)
        const snapshot = await capture(request.target, context?.signal)
        const assets = await captureAssets(snapshot.document, request.target, context?.signal)
        const fonts = await fontDirectory(options.fontDirectory)
        const chromiumExecutablePath = request.format === "markdown" ? undefined : await getChromium()
        const operationId = request.operationId ?? randomUUID()
        if (request.format === "docx") {
          const requestHash = await digest({ target: snapshot.target, documentId: snapshot.document.id, revision: snapshot.revision, format: request.format, options: request.options ?? {}, pages: request.pages, ppi: request.ppi, assets: assets.map(({ nodeId, assetId, mimeType, sha256 }) => ({ nodeId, assetId, mimeType, sha256 })) })
          await reserveDocxExport(auth, snapshot.target, operationId, requestHash, context?.signal)
        }
        return detachedJobs.start({
          kind: "render", root, directory, target: request.target, format: request.format, options: request.options,
          pages: request.pages ? [...request.pages] : undefined, ppi: request.ppi,
          fontDirectory: fonts, chromiumExecutablePath,
          document: snapshot.document, revision: snapshot.revision,
          assets: assets.map(asset => ({ ...asset, bytes: Buffer.from(asset.bytes).toString("base64") })),
        }, context?.signal, operationId)
      },
    },
    imports: {
      async start(request, context) {
        const source = validateImportSource(request.source)
        const owner = await principalId(request, context)
        if (!owner) throw new RuntimeError("FORBIDDEN", "The import owner could not be resolved.")
        return detachedJobs.start({ kind: "import", root, directory, fileName: source.fileName, mimeType: source.mimeType, bytes: Buffer.from(source.bytes).toString("base64"), target: request.target, destination: request.destination, options: request.options, principalId: owner }, context?.signal)
      },
      preview: async (request, context) => (await importService()).preview(request, context),
      readReview: async (id, paging, context) => (await importService()).readReview(id, paging, context),
      commit: async (request, context) => (await importService()).commit(request, context),
    },
    jobs: {
      status: async (request, signal) => { checkAbort(signal); return jobs.status(request.jobId) },
      cancel: async (request, signal) => { checkAbort(signal); return jobs.cancel(request.jobId) },
      wait: (request, signal) => jobs.wait(request.jobId, { timeoutMs: request.timeoutMs, signal }),
      async artifact(request, signal) { checkAbort(signal); const artifact = await store.readArtifact(request.artifactId); return { artifact: artifact.metadata, path: path.join(directory, "artifacts", `${artifact.metadata.id}.bin`) } },
      async writeArtifact(request, signal) {
        checkAbort(signal)
        const artifact = await store.readArtifact(request.artifactId)
        const destination = await resolveProjectPath(root, request.destinationPath, true)
        await writeAtomicFile(destination, artifact.bytes, { overwrite: request.overwrite, signal })
        return { artifact: artifact.metadata, path: destination }
      },
    },
    assets: new AssetService(root, repository, operations, auth),
    templates: new TemplateService(auth, operations),
    history: new HistoryService(root, repository, operations, auth),
    sync: new SyncService(root, cloud), ai, account: new AccountService(auth),
    async close() { await jobs.close(); if (importer) await (await importer).close(); if (renderer) await (await renderer).close() },
  }
}
