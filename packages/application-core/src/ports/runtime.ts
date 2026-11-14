import type { AgentScope } from "@underleaf/contracts/auth/agent"
import type { CapabilityManifest, OperationCapability } from "@underleaf/contracts/agent/capabilities"
import type { Diagnostic } from "@underleaf/contracts/agent/results"
import type { JobStatusResult } from "@underleaf/contracts/agent/jobs"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import type { FormatSpec } from "@underleaf/contracts/format-spec"
import type { FormatReport } from "@underleaf/document-core/format-spec"
import type { DocumentLifecycleService } from "../services/lifecycle"
import type { DocumentOperationService } from "../services/operations"
import type { BoundedDocumentReader } from "../services/read"
import type { ImportPreviewRequest, ImportService } from "./import"
import type { MutationReceipt, OperationActor, RepositoryDocument } from "./documents"
import type { RenderFormat } from "./render"
import type {
  AccountServicePort,
  AssetServicePort,
  HistoryServicePort,
  RuntimeArtifactResult,
  DocumentCopyPort,
  TemplateServicePort,
} from "./runtime-workflows"
import type { RuntimeJsonValue } from "./runtime-workflows"
import type { OperationContext } from "./render"

export interface FormatCheckRequest {
  target: DocumentTarget
  /** A built-in spec id, or a full spec. */
  spec: string | FormatSpec
  /** Render the document to measure page count and layout overflow. Defaults to true; false skips those rules. */
  measure?: boolean
}

export interface FormatCheckResult extends FormatReport {
  target: DocumentTarget
  revision: string
  spec: { id: string; name: string }
  /** Page count from the print render; absent when nothing was rendered. */
  pageCount?: number
}

export interface RuntimeConnectionProfile {
  name: string
  apiUrl: string
}

export interface RuntimeLoginChallenge {
  /** Opaque in-memory handle. The underlying device code is never returned to a transport. */
  loginId: string
  profile: string
  userCode: string
  verificationUri: string
  verificationUriComplete: string
  expiresIn: number
  interval: number
}

export interface RuntimeAuthStatus {
  connected: boolean
  profile: string
  user?: { id: string; email: string; name: string | null }
  grant?: { id: string; name: string }
}

export interface RuntimeProfileSummary extends RuntimeConnectionProfile {
  connected: boolean
  isDefault: boolean
}

export interface AuthRuntimePort {
  beginLogin(request: { profile: RuntimeConnectionProfile; scopes: readonly AgentScope[]; clientName: string }, signal?: AbortSignal): Promise<RuntimeLoginChallenge>
  completeLogin(request: { loginId: string }, signal?: AbortSignal): Promise<RuntimeAuthStatus>
  cancelLogin(request: { loginId: string }): void
  status(request: { profile: string }): Promise<RuntimeAuthStatus>
  logout(request: { profile: string }, signal?: AbortSignal): Promise<void>
  listProfiles(): Promise<readonly RuntimeProfileSummary[]>
  setDefaultProfile(request: { profile: string }): Promise<void>
}

export interface RuntimeCatalogItem {
  id: string
  label: string
  description?: string
  metadata?: Readonly<Record<string, string | number | boolean | null>>
  schema?: RuntimeJsonValue
  example?: RuntimeJsonValue
  editableProperties?: RuntimeJsonValue
}

export interface RuntimeDiscoveryPort {
  capabilities(request?: { targetKinds?: readonly DocumentTarget["kind"][] }): CapabilityManifest
  operation(name: string): OperationCapability | null
  fonts(): Promise<readonly RuntimeCatalogItem[]>
  presets(): Promise<readonly RuntimeCatalogItem[]>
  formats(): Promise<readonly RuntimeCatalogItem[]>
  nodeSchema(nodeType: string): RuntimeCatalogItem | null
}

export interface RuntimeRenderRequest {
  target: DocumentTarget
  operationId?: string
  format: RenderFormat
  options?: Readonly<Record<string, unknown>>
  pages?: readonly number[]
  ppi?: number
}

export interface RuntimeRenderContext extends OperationContext {
  /**
   * The caller waits for the job and outlives it, so the runtime may run it in
   * this process instead of a detached worker. The job stays durable and cancellable.
   */
  attached?: boolean
}

export interface RuntimeRenderPort {
  /** Captures one document revision and starts a durable, cancellable rendering job. */
  start(request: RuntimeRenderRequest, context?: RuntimeRenderContext): Promise<JobStatusResult>
}

export interface RuntimeJobPort {
  wait(request: { jobId: string; timeoutMs?: number }, signal?: AbortSignal): Promise<JobStatusResult>
  status(request: { jobId: string }, signal?: AbortSignal): Promise<JobStatusResult>
  cancel(request: { jobId: string }, signal?: AbortSignal): Promise<JobStatusResult>
  artifact(request: { artifactId: string }, signal?: AbortSignal): Promise<RuntimeArtifactResult>
  writeArtifact(request: { artifactId: string; destinationPath: string; overwrite?: boolean }, signal?: AbortSignal): Promise<RuntimeArtifactResult>
}

/**
 * The single runtime boundary used by CLI and MCP. Its groups are domain services,
 * never shell commands, so both transports enforce the same targets and revisions.
 */
export interface UnderleafAgentRuntime {
  actor: OperationActor
  discovery: RuntimeDiscoveryPort
  auth: AuthRuntimePort
  documents: DocumentLifecycleService & {
    read: BoundedDocumentReader["read"]
    capture(target: DocumentTarget, signal?: AbortSignal): Promise<RepositoryDocument>
    /** The compile-free document check; the same diagnostics a write returns. Never changes the document. */
    check(target: DocumentTarget, signal?: AbortSignal): Promise<{ target: DocumentTarget; revision: string; diagnostics: Diagnostic[] }>
    /** Check a document against a format spec without changing it; renders to measure pages and overflow unless `measure` is false. */
    checkAgainst(request: FormatCheckRequest, signal?: AbortSignal): Promise<FormatCheckResult>
    /** The built-in format specs. */
    formatSpecs(): readonly { id: string; name: string; description?: string }[]
    link(target: DocumentTarget, signal?: AbortSignal): Promise<{ target: DocumentTarget; webUrl?: string; path?: string }>
  }
  operations: Pick<DocumentOperationService, "apply"> & {
    receipt(request: { target: DocumentTarget; operationId: string }, signal?: AbortSignal): Promise<MutationReceipt | null>
  }
  render: RuntimeRenderPort
  imports: ImportService & {
    start(request: ImportPreviewRequest, context?: OperationContext): Promise<JobStatusResult>
  }
  jobs: RuntimeJobPort
  assets: AssetServicePort
  templates: TemplateServicePort
  history: HistoryServicePort
  copies: DocumentCopyPort
  live: LiveSessionPort
  account: AccountServicePort
}

/** A local file open in the local editor. The file stays the stored copy. */
export interface LiveFileSession {
  sessionId: string
  url: string
  path: string
  /** Read-only live preview of the rendered pages, when the host serves one. */
  previewUrl?: string
  /** Resolves when the session ends. */
  closed: Promise<void>
  /** Merge the file into the open editor now, after a write from this process. */
  sync?(): Promise<void>
  close(): Promise<void>
}

export interface LiveSessionPort {
  /**
   * Open a local file in the local editor (a loopback server in this process)
   * and keep it written while the session runs. Needs no account or network.
   */
  openFile(request: { target: Extract<DocumentTarget, { kind: "local" }> }, signal?: AbortSignal): Promise<LiveFileSession>
}
