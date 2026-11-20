import path from "node:path"
import { randomUUID } from "node:crypto"
import { fileURLToPath } from "node:url"
import { access, lstat, readFile, stat } from "node:fs/promises"
import { constants } from "node:fs"
import { z } from "zod"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { createDocumentOperationService } from "@underleaf/application-core/operations"
import { createDocumentLifecycleService } from "@underleaf/application-core/lifecycle"
import { createBoundedDocumentReader } from "@underleaf/application-core/read"
import { documentChecker } from "./check/document-checker"
import { checkAgainstSpec, listFormatSpecs } from "./check/format-spec-check"
import { compactReadRenderer, markdownOperationExpander } from "./markdown/codec"
import { IMPORT_DESTINATION_SCHEMA } from "@underleaf/application-core/import"
import { OPERATION_ENVELOPE_SCHEMA } from "@underleaf/contracts/agent/operations"
import { DOCUMENT_TARGET_SCHEMA } from "@underleaf/contracts/agent/targets"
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
import { DocumentCopyService } from "./copy/service"
import { createLocalEditorHost } from "./local-editor/host"
import { createLocalAgentHost } from "./agent-host/host"
import { LocalTemplateStore } from "./templates/local-store"
import type { LocalEditorMount } from "./local-editor/server"
import { FileImportReviewStore } from "./import/review-store"
import { createImportCommit } from "./import/commit"
import { FileJobStore, JobManager } from "./jobs/store"
import { DetachedJobRunner } from "./jobs/detached"
import { validateImportSource } from "./import/source"
import { createDiscovery } from "./discovery"
import { AccountService } from "./account/service"
import { RuntimeError, checkAbort, hasErrorCode } from "./errors"
import { reserveDocxExport } from "./render/entitlements"
import { validateRenderOptions } from "./render/options"
import { writeAtomicFile } from "./files/io"
import { resolveProjectPath } from "./files/paths"
import { hasStandaloneFonts, standaloneFontDirectory } from "./standalone"
import { defaultCacheDirectory } from "./cache-directory"

export interface NodeRuntimeOptions {
  projectRoot?: string
  stateDirectory?: string
  /** Downloaded browsers and rendered diagrams. Defaults beside an explicit state directory, else the OS cache. */
  cacheDirectory?: string
  source?: "cli" | "mcp"
  fontDirectory?: string
  chromiumExecutablePath?: string
  auth?: AuthService
  /** Directory holding the built web editor for `open`; defaults to the installed or source build. */
  editorDirectory?: string
  /** Extra routes on the local editor server, e.g. the live preview. */
  editorMounts?: readonly LocalEditorMount[]
  /** Port the local editor tries first (falls back to a free one when taken). Default: a free port. */
  editorPort?: number
  /**
   * How to start this CLI (`[executable, ...entry]`). With it, the local
   * editor can run Claude Code or Codex on the open file, giving them this
   * CLI's MCP server.
   */
  agentLauncher?: readonly string[]
}
export interface NodeRuntime extends UnderleafAgentRuntime { close(): Promise<void> }

const installationSchema = z.object({
  version: z.literal(1),
  target: z.string().trim().min(1).max(100),
  nodeVersion: z.string().trim().min(1).max(100),
  /** Older releases bundled Chromium; current ones resolve a browser when a diagram needs one. */
  chromium: z.string().trim().min(1).max(4096).optional(),
}).strict()

const renderStartSchema = z.object({
  target: DOCUMENT_TARGET_SCHEMA,
  operationId: z.string().trim().min(1).max(128).optional(),
  format: z.enum(["pdf", "png", "html", "markdown", "docx", "latex", "web", "slides", "email"]),
  options: z.record(z.string(), z.unknown()).optional(),
  pages: z.array(z.number().int().positive()).max(100).optional(),
  ppi: z.number().int().min(72).max(600).optional(),
}).strict().superRefine((request, context) => {
  if (request.pages && new Set(request.pages).size !== request.pages.length) {
    context.addIssue({ code: "custom", path: ["pages"], message: "Page numbers must be unique." })
  }
  if (request.format === "png" && request.pages?.length === 0) {
    context.addIssue({ code: "custom", path: ["pages"], message: "PNG rendering requires at least one selected page." })
  }
})

const importStartScopeSchema = z.object({
  target: DOCUMENT_TARGET_SCHEMA.optional(),
  destination: IMPORT_DESTINATION_SCHEMA.optional(),
  options: z.record(z.string(), z.unknown()).optional(),
}).strict().superRefine((scope, context) => {
  if (scope.target !== undefined && scope.destination !== undefined) {
    context.addIssue({ code: "custom", path: ["destination"], message: "Choose an existing target or a new destination, not both." })
  }
})

const pdfImportOptionsSchema = z.object({ localOcr: z.boolean().default(true) }).strict()
const noImportOptionsSchema = z.object({}).strict()

function parsedBoundary<S extends z.ZodType>(label: string, schema: S, value: unknown): z.infer<S> {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw new RuntimeError("INVALID_INPUT", `${label}: ${parsed.error.issues[0]?.message ?? "unknown validation error"}.`, { details: { issues: parsed.error.issues } })
  }
  return parsed.data
}

function parseImportStartOptions(
  format: ReturnType<typeof validateImportSource>["format"],
  value: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> {
  if (format === "pdf") {
    const parsed = parsedBoundary("Invalid PDF import option", pdfImportOptionsSchema, value ?? {})
    return parsed
  }
  return parsedBoundary(`Invalid ${format} import option`, noImportOptionsSchema, value ?? {})
}

function fontDirectoryCandidates(configured?: string): string[] {
  return configured
    ? [path.resolve(configured)]
    : [fileURLToPath(new URL("./assets/fonts/", import.meta.url)), fileURLToPath(new URL("../../../public/fonts/", import.meta.url))]
}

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
    if (parsed.data.chromium === undefined) return undefined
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

async function fontDirectory(configured: string | undefined, cacheDirectory: string, required = true): Promise<string> {
  // The single-file executable carries its fonts embedded; renders read them from disk.
  if (configured === undefined && hasStandaloneFonts()) return standaloneFontDirectory(cacheDirectory)
  const candidates = fontDirectoryCandidates(configured)
  if (!required) return candidates[0]!
  for (const candidate of candidates) {
    try { if ((await stat(candidate)).isDirectory()) { await access(candidate, constants.R_OK); return candidate } }
    catch { /* Try the next installation layout. */ }
  }
  throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Bundled fonts are missing. Repair the Underleaf installation or set its font directory.")
}

function mediaRequirements(
  content: readonly unknown[],
  assetNodeIds: ReadonlySet<string>,
): { mermaid: boolean; chart: boolean } {
  let mermaid = false
  let chart = false
  const pending: unknown[] = [...content]
  while (pending.length > 0 && (!mermaid || !chart)) {
    const value = pending.pop()
    if (!value || typeof value !== "object" || Array.isArray(value)) continue
    const node = value as Record<string, unknown>
    if (Array.isArray(node.children)) pending.push(...node.children)
    if (typeof node.id === "string" && assetNodeIds.has(node.id)) continue
    if (node.type === "mermaid" && typeof node.source === "string" && node.source.trim()) mermaid = true
    if (node.type === "barchart") chart = true
  }
  return { mermaid, chart }
}

/** CLI and MCP share this composition root; platform details stay behind its typed ports. */
export async function createNodeRuntime(options: NodeRuntimeOptions): Promise<NodeRuntime> {
  const root = path.resolve(options.projectRoot ?? process.cwd())
  const directory = path.resolve(options.stateDirectory ?? defaultConfigDirectory())
  const cacheDirectory = path.resolve(options.cacheDirectory ?? (options.stateDirectory ? path.join(directory, "cache") : defaultCacheDirectory()))
  const actor = { source: options.source ?? "cli" } as const
  let chromium: Promise<string | undefined> | undefined
  const getChromium = () => chromium ??= chromiumExecutable(options.chromiumExecutablePath)
  const auth = options.auth ?? new AuthService({ profiles: new ProfileStore(directory) })
  const localEditor = createLocalEditorHost({
    root,
    ...(options.editorDirectory ? { editorDirectory: options.editorDirectory } : {}),
    ...(options.editorMounts ? { mount: options.editorMounts } : {}),
    ...(options.editorPort !== undefined ? { port: options.editorPort, portFallback: true } : {}),
    ...(options.agentLauncher?.length ? { agents: createLocalAgentHost({ root, launcher: options.agentLauncher }) } : {}),
    fontDirectories: async () => [await fontDirectory(options.fontDirectory, cacheDirectory)],
  })
  const cloud = new CloudDocuments(auth), local = new LocalDocumentRepository(root), localLifecycle = new LocalLifecycle(root)
  const repository = createRoutingRepository(local, cloud)
  const localOperations = createDocumentOperationService({ repository, expandOperations: markdownOperationExpander, checkDocument: documentChecker })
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
  const reader = createBoundedDocumentReader(repository, { compact: compactReadRenderer })
  const store = new FileJobStore(directory), jobs = new JobManager(store)
  const detachedJobs = new DetachedJobRunner(jobs)
  const capture: UnderleafAgentRuntime["documents"]["capture"] = async (target, signal) => {
    checkAbort(signal)
    const read = await repository.read(target, undefined, signal)
    if (read.kind === "version-not-visible") throw new RuntimeError("VERSION_NOT_YET_VISIBLE", "The committed document is not visible yet. Retry its read.", { retryable: true })
    if (read.kind !== "found") throw new RuntimeError("TARGET_NOT_FOUND", "The selected document does not exist.")
    return read.snapshot
  }
  let importer: Promise<import("./import/service").NodeImportService> | undefined
  const principalId: NonNullable<import("./import/service").NodeImportServiceOptions["principalId"]> = async scope => {
    const profile = scope.target?.kind === "cloud" ? scope.target.profile : scope.destination?.kind === "cloud" ? scope.destination.profile : undefined
    if (!profile) return `local:${root}`
    const status = await auth.status(profile)
    if (!status.connected || !status.user) throw new RuntimeError("AUTH_REQUIRED", "Sign in before reviewing or committing cloud imports.")
    return status.user.id
  }
  const captureAssets = async (document: import("@underleaf/document-core/schema").UnderleafDocument, target: import("@underleaf/contracts/agent/targets").DocumentTarget, signal?: AbortSignal) => {
    return captureDocumentAssets(document, target, { root, auth, signal })
  }
  const importService = () => importer ??= (async () => (await import("./import/service")).createNodeImportService({
    reviews: new FileImportReviewStore(directory), commit: createImportCommit(operations, lifecycle, localLifecycle, actor), principalId,
  }))()
  const runtime: NodeRuntime = {
    actor, discovery: createDiscovery(), auth: createAuthRuntime(auth),
    documents: { ...lifecycle, read: reader.read, capture, async check(target, signal) {
      const snapshot = await capture(target, signal)
      return { target: snapshot.target, revision: snapshot.revision, diagnostics: (await documentChecker(snapshot.document.content, snapshot.document.publishing)).slice(0, 500) }
    }, async checkAgainst(request, signal) {
      return checkAgainstSpec({ capture, render: runtime.render, jobs: runtime.jobs }, request, signal)
    }, formatSpecs: listFormatSpecs, async link(target, signal) {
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
        const parsed = renderStartSchema.safeParse(request)
        if (!parsed.success) {
          throw new RuntimeError("INVALID_INPUT", `Invalid render request: ${parsed.error.issues[0]?.message ?? "unknown validation error"}.`, { details: { issues: parsed.error.issues } })
        }
        const input = parsed.data
        validateRenderOptions(input.format, input.options)
        const snapshot = await capture(input.target, context?.signal)
        const assets = await captureAssets(snapshot.document, input.target, context?.signal)
        const media = mediaRequirements(snapshot.document.content, new Set(assets.map(asset => asset.nodeId)))
        const needsFonts = input.format === "pdf" || input.format === "png" || input.format === "html" || input.format === "web" || input.format === "slides" || input.format === "email" || (input.format !== "markdown" && media.chart)
        const fonts = await fontDirectory(options.fontDirectory, cacheDirectory, needsFonts)
        const chromiumExecutablePath = input.format !== "markdown" && media.mermaid ? await getChromium() : undefined
        const operationId = input.operationId ?? randomUUID()
        // Local files export on this machine without an account; only cloud documents use the weekly quota.
        if (input.format === "docx" && snapshot.target.kind === "cloud") {
          const requestHash = await digest({ target: snapshot.target, documentId: snapshot.document.id, revision: snapshot.revision, format: input.format, options: input.options ?? {}, pages: input.pages, ppi: input.ppi, assets: assets.map(({ nodeId, assetId, mimeType, sha256 }) => ({ nodeId, assetId, mimeType, sha256 })) })
          await reserveDocxExport(auth, snapshot.target, operationId, requestHash, context?.signal)
        }
        const job = {
          target: input.target, format: input.format, options: input.options,
          pages: input.pages ? [...input.pages] : undefined, ppi: input.ppi,
          fontDirectory: fonts, chromiumExecutablePath, cacheDirectory,
          document: snapshot.document, revision: snapshot.revision,
        }
        // An attached caller waits anyway, so skip the worker process and its polling.
        // Operation IDs keep the detached path, which owns their replay and recovery.
        if (context?.attached && input.operationId === undefined) {
          const { runRenderJob } = await import("./jobs/render-job")
          const started = await jobs.start(jobContext => runRenderJob({ ...job, assets }, {
            ...jobContext,
            onProgress: progress => { jobContext.onProgress?.(progress); context.onProgress?.(progress) },
          }))
          context.signal?.addEventListener("abort", () => { void jobs.cancel(started.jobId).catch(() => undefined) }, { once: true })
          return started
        }
        return detachedJobs.start({
          kind: "render", root, directory, ...job,
          assets: assets.map(asset => ({ ...asset, bytes: Buffer.from(asset.bytes).toString("base64") })),
        }, context?.signal, operationId)
      },
    },
    imports: {
      async start(request, context) {
        const scope = parsedBoundary("Invalid import target, destination, or options", importStartScopeSchema, {
          target: request.target,
          destination: request.destination,
          options: request.options,
        })
        const source = validateImportSource(request.source)
        const importOptions = parseImportStartOptions(source.format, scope.options)
        const owner = await principalId({ ...(scope.target ? { target: scope.target } : {}), ...(scope.destination ? { destination: scope.destination } : {}) }, context)
        if (!owner) throw new RuntimeError("FORBIDDEN", "The import owner could not be resolved.")
        return detachedJobs.start({ kind: "import", root, directory, fileName: source.fileName, mimeType: source.mimeType, bytes: Buffer.from(source.bytes).toString("base64"), target: scope.target, destination: scope.destination, options: importOptions, principalId: owner }, context?.signal)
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
    templates: new TemplateService(auth, operations, new LocalTemplateStore(path.join(directory, "templates"))),
    history: new HistoryService(root, repository, operations, auth),
    copies: new DocumentCopyService(root, cloud),
    live: localEditor,
    account: new AccountService(auth),
    async close() { await localEditor.close(); await jobs.close(); if (importer) await (await importer).close(); },
  }
  return runtime
}
