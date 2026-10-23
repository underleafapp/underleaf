import path from "node:path"
import { mkdir } from "node:fs/promises"
import type { SyncServicePort, SyncStatusResult } from "@underleaf/application-core/runtime-workflows"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { OPERATION_ENVELOPE_SCHEMA, type OperationEnvelope } from "@underleaf/contracts/agent/operations"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { digest, documentRevision } from "@underleaf/document-core/digest"
import { CloudDocuments } from "../cloud/documents"
import { CloudLifecycle } from "../cloud/lifecycle"
import { cloudWireTarget } from "../cloud/targets"
import { AuthService } from "../auth/service"
import { LocalDocumentRepository } from "../documents/local-repository"
import { captureDocumentAssets, documentImageReferences } from "../assets/capture"
import { cacheDocumentAssets, readCachedAssets } from "../assets/cache"
import { fileDigest, publishFileUnderLock, readBoundedFile } from "../files/io"
import { withFileLock } from "../files/lock"
import { resolveProjectPath } from "../files/paths"
import { RuntimeError, checkAbort, hasErrorCode } from "../errors"
import {
  cloudTarget as requireCloudTarget,
  documentState,
  listUnfinished,
  readBinding,
  readOperation,
  saveIntent,
  writeBinding,
  type SyncBinding,
  type SyncIntent,
} from "./journal"

const localBytes = (document: UnderleafDocument) => new TextEncoder().encode(`${JSON.stringify(document, null, 2)}\n`)
const abortableOptions = (signal?: AbortSignal) => ({ signal, timeoutMs: 60_000 })

type CloudTarget = Extract<DocumentTarget, { kind: "cloud" }>
type LocalTarget = Extract<DocumentTarget, { kind: "local" }>
interface Identity { principalId: string; apiOrigin: string }

function assertLocalDigest(value: string | undefined): void {
  if (value !== undefined && !/^[a-f0-9]{64}$/.test(value)) {
    throw new RuntimeError("INVALID_INPUT", "The expected local file digest must be a 64-character SHA-256 hash.")
  }
}

function sameCloudTarget(left: CloudTarget, right: CloudTarget): boolean {
  return left.profile === right.profile && left.documentId === right.documentId
}

function isOffline(error: unknown): boolean {
  return error instanceof RuntimeError && (error.retryable || error.code === "TIMEOUT" || error.code === "STORAGE_UNAVAILABLE")
}

function imageContentWithDataUrls(document: UnderleafDocument, assets: readonly { nodeId: string; mimeType: string; bytes: Uint8Array }[]): UnderleafDocument {
  const byNode = new Map(assets.map(asset => [asset.nodeId, `data:${asset.mimeType};base64,${Buffer.from(asset.bytes).toString("base64")}`]))
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit)
    if (!value || typeof value !== "object") return value
    const node = value as Record<string, unknown>
    const children = Array.isArray(node.children) ? node.children.map(visit) : node.children
    const url = typeof node.id === "string" ? byNode.get(node.id) : undefined
    if (node.type !== "img" || !url) return { ...node, ...(Array.isArray(children) ? { children } : {}) }
    return { ...node, url, ...(typeof node.imageUrl === "string" ? { imageUrl: url } : {}), ...(typeof node.preview === "string" ? { preview: url } : {}), ...(Array.isArray(children) ? { children } : {}) }
  }
  return UNDERLEAF_DOCUMENT_SCHEMA.parse({ ...document, content: visit(document.content) })
}

function isCloudResult(result: unknown): result is Extract<import("@underleaf/contracts/agent/results").OperationResult, { ok: true }> {
  return !!result && typeof result === "object" && "ok" in result && (result as { ok?: unknown }).ok === true
}

/** Durable sync for portable V2 files. Every local commit and replay is serialized by the document lock. */
export class SyncService implements SyncServicePort {
  private readonly local: LocalDocumentRepository
  private readonly lifecycle: CloudLifecycle
  private readonly auth: AuthService

  constructor(private readonly root: string, private readonly cloud: CloudDocuments, lifecycle?: CloudLifecycle) {
    this.root = path.resolve(root)
    this.local = new LocalDocumentRepository(this.root)
    this.auth = cloud.auth
    this.lifecycle = lifecycle ?? new CloudLifecycle(this.auth)
  }

  private async localFile(target: LocalTarget, allowMissing = true): Promise<{ file: string; target: LocalTarget }> {
    const file = await resolveProjectPath(this.root, target.path, allowMissing)
    return { file, target: { kind: "local", path: file } }
  }

  private async identity(profile: string, signal?: AbortSignal): Promise<Identity> {
    const connection = await this.auth.access(profile, signal)
    const credential = await this.auth.credentials.get(profile)
    if (!credential) throw new RuntimeError("AUTH_REQUIRED", "Sign in before syncing this document.")
    return { principalId: credential.user.id, apiOrigin: connection.profile.apiUrl }
  }

  private async assertIdentity(profile: string, principalId: string, apiOrigin: string, signal?: AbortSignal): Promise<void> {
    const identity = await this.identity(profile, signal)
    if (identity.principalId !== principalId || identity.apiOrigin !== apiOrigin) {
      throw new RuntimeError("FORBIDDEN", "This local sync link belongs to a different Underleaf account or server. Reconnect it with its original account.")
    }
  }

  private async assertBinding(binding: SyncBinding | null, target: CloudTarget, identity: Identity): Promise<void> {
    if (!binding) return
    if (!sameCloudTarget(binding.cloudTarget, target)) throw new RuntimeError("CONFLICT", "This local file is already linked to another cloud document.")
    if (binding.principalId !== identity.principalId || binding.apiOrigin !== identity.apiOrigin) {
      throw new RuntimeError("FORBIDDEN", "This local sync link belongs to a different Underleaf account or server.")
    }
  }

  private async assertNoOtherPending(file: string, operationId: string): Promise<void> {
    const pending = (await listUnfinished(file)).find(item => item.operationId !== operationId)
    if (pending) throw new RuntimeError("COMMIT_UNKNOWN", "A previous sync operation needs recovery. Retry it with its original operation ID before starting another sync.", { retryable: true, details: { operationId: pending.operationId } })
  }

  private async fileDigestOrNull(file: string, signal?: AbortSignal): Promise<string | null> {
    try { return fileDigest(await readBoundedFile(file, undefined, signal)) }
    catch (error) { if (hasErrorCode(error, "ENOENT")) return null; throw error }
  }

  private async snapshot(target: LocalTarget, signal?: AbortSignal) {
    const result = await this.local.read(target, undefined, signal)
    return result.kind === "found" ? result.snapshot : null
  }

  protected captureAssets(...args: Parameters<typeof captureDocumentAssets>) {
    return captureDocumentAssets(...args)
  }

  async pull(request: Parameters<SyncServicePort["pull"]>[0], signal?: AbortSignal): ReturnType<SyncServicePort["pull"]> {
    const target = requireCloudTarget(request.cloudTarget)
    const destination = await this.localFile({ kind: "local", path: request.destinationPath })
    const overwrite = request.overwrite ?? false
    const requestHash = await digest({ action: "pull", target, destination: destination.target.path, overwrite })
    await mkdir(path.dirname(destination.file), { recursive: true })
    return withFileLock(destination.file, async () => {
      const existing = await readOperation(destination.file, request.operationId)
      if (existing) {
        this.assertReplay(existing, requestHash, "pull")
        if (existing.phase === "conflicted") throw new RuntimeError("STALE_REVISION", "The local file changed during the previous pull. Read it and start a new pull with a new operation ID.")
        if (existing.phase === "complete") return { target: destination.target, revision: existing.documentRevision, fileDigest: existing.afterFileDigest }
        await this.finishPull(destination.file, existing, signal)
        return { target: destination.target, revision: existing.documentRevision, fileDigest: existing.afterFileDigest }
      }
      await this.assertNoOtherPending(destination.file, request.operationId)
      const current = await this.snapshot(destination.target, signal)
      if (current && !overwrite) throw new RuntimeError("CONFLICT", "The destination already exists. Explicitly choose overwrite to replace it.")
      const identity = await this.identity(target.profile, signal)
      const binding = await readBinding(destination.file)
      await this.assertBinding(binding, target, identity)
      const remote = await this.cloud.read(target, undefined, signal)
      if (remote.kind === "not-found") throw new RuntimeError("TARGET_NOT_FOUND", "The selected cloud document does not exist.")
      if (remote.kind !== "found" || remote.snapshot.serverVersion === undefined) throw new RuntimeError("VERSION_NOT_YET_VISIBLE", "The cloud document is not visible yet. Retry the pull.", { retryable: true })
      const assets = await captureDocumentAssets(remote.snapshot.document, target, { root: this.root, auth: this.auth, signal })
      await cacheDocumentAssets(destination.file, remote.snapshot.document, assets, signal)
      const data = localBytes(remote.snapshot.document)
      const intent: SyncIntent = {
        version: 1, operationId: request.operationId, requestHash, kind: "pull", phase: "remote-committed",
        localTarget: destination.target, cloudTarget: target, principalId: identity.principalId, apiOrigin: identity.apiOrigin,
        beforeFileDigest: current?.fileDigest ?? null, afterFileDigest: fileDigest(data), document: remote.snapshot.document,
        documentRevision: remote.snapshot.revision, localRevision: remote.snapshot.revision, serverVersion: remote.snapshot.serverVersion,
        resultTarget: target, assetIds: assets.map(asset => asset.assetId),
      }
      await saveIntent(destination.file, intent)
      await this.finishPull(destination.file, intent, signal)
      return { target: destination.target, revision: intent.documentRevision, fileDigest: intent.afterFileDigest }
    }, abortableOptions(signal))
  }

  private assertReplay(intent: SyncIntent, requestHash: string, kind: SyncIntent["kind"]): void {
    if (intent.kind !== kind || intent.requestHash !== requestHash) throw new RuntimeError("OPERATION_ID_REUSED", "This sync operation ID was already used with different arguments.")
  }

  private async finishPull(file: string, intent: SyncIntent, signal?: AbortSignal): Promise<void> {
    const target = intent.cloudTarget
    if (!target) throw new RuntimeError("STORAGE_UNAVAILABLE", "The pull recovery record has no cloud target.")
    await this.assertIdentity(target.profile, intent.principalId, intent.apiOrigin, signal)
    let assets: Map<string, import("@underleaf/application-core/render").DocumentAsset>
    try { assets = await readCachedAssets(this.root, file, intent.document, signal) }
    catch (error) {
      if (!(error instanceof RuntimeError) || !["ASSET_MISSING", "DOCUMENT_INVALID"].includes(error.code)) throw error
      assets = new Map()
    }
    const references = documentImageReferences(intent.document)
    if (assets.size !== references.length) {
      const captured = await captureDocumentAssets(intent.document, target, { root: this.root, auth: this.auth, signal })
      await cacheDocumentAssets(file, intent.document, captured, signal)
      assets = new Map(captured.map(asset => [asset.nodeId, asset]))
    }
    if (assets.size !== references.length) throw new RuntimeError("ASSET_MISSING", "The cloud document's images could not be captured completely.")
    const actual = await this.fileDigestOrNull(file, signal)
    if (actual !== intent.afterFileDigest) {
      if (actual !== intent.beforeFileDigest) {
        await saveIntent(file, { ...intent, phase: "conflicted" })
        throw new RuntimeError("STALE_REVISION", "The destination changed during the pull. The cloud copy was preserved; read the local file before retrying.")
      }
      try {
        await publishFileUnderLock(file, localBytes(intent.document), {
          overwrite: intent.beforeFileDigest !== null,
          ...(intent.beforeFileDigest ? { expectedDigest: intent.beforeFileDigest } : {}),
          signal,
        })
      } catch (error) {
        const after = await this.fileDigestOrNull(file).catch(() => null)
        if (after !== intent.afterFileDigest) {
          if (error instanceof RuntimeError && error.code === "STALE_REVISION") {
            await saveIntent(file, { ...intent, phase: "conflicted" })
            throw error
          }
          throw error
        }
      }
    }
    const binding: SyncBinding = {
      version: 1, cloudTarget: target, principalId: intent.principalId, apiOrigin: intent.apiOrigin,
      baseRevision: intent.documentRevision, serverVersion: intent.serverVersion!,
      baseLocalRevision: intent.localRevision, baseFileDigest: intent.afterFileDigest, updatedAt: new Date().toISOString(),
    }
    await writeBinding(file, binding)
    await saveIntent(file, { ...intent, phase: "complete" })
  }

  async push(request: Parameters<SyncServicePort["push"]>[0], signal?: AbortSignal): ReturnType<SyncServicePort["push"]> {
    if ((request.cloudTarget === undefined) === (request.createAt === undefined)) throw new RuntimeError("INVALID_INPUT", "Choose exactly one cloud document to update or profile to create in.")
    const localTarget = await this.localFile(request.localTarget)
    const target = request.cloudTarget ? requireCloudTarget(request.cloudTarget) : undefined
    const createProfile = request.createAt?.profile
    const expected = request.expectedRevision
    assertLocalDigest(request.expectedLocalDigest)
    if (target && (!expected?.revision || !expected.serverVersion || expected.fileDigest !== undefined)) throw new RuntimeError("INVALID_INPUT", "Updating a cloud document requires its observed revision and server version.")
    if (!target && expected) throw new RuntimeError("INVALID_INPUT", "A new cloud document has no prior revision.")
    const requestHash = await digest({ action: "push", localTarget: localTarget.target.path, target: target ?? null, createProfile: createProfile ?? null, expected: expected ?? null, expectedLocalDigest: request.expectedLocalDigest ?? null })
    return withFileLock(localTarget.file, async () => {
      const existing = await readOperation(localTarget.file, request.operationId)
      if (existing) {
        this.assertReplay(existing, requestHash, "push")
        if (existing.phase === "conflicted") throw new RuntimeError("STALE_REVISION", "The source changed during the previous push. Read it and start a new push with a new operation ID.")
        if (existing.phase === "complete" || existing.phase === "remote-committed") {
          if (existing.phase === "remote-committed") await this.finishPush(localTarget.file, existing, signal)
          return this.pushResult(existing)
        }
        const finished = await this.commitPush(localTarget.file, existing, signal)
        return this.pushResult(finished)
      }
      await this.assertNoOtherPending(localTarget.file, request.operationId)
      const snapshot = await this.snapshot(localTarget.target, signal)
      if (!snapshot) throw new RuntimeError("TARGET_NOT_FOUND", "The local source document does not exist.")
      if (request.expectedLocalDigest !== undefined && snapshot.fileDigest !== request.expectedLocalDigest) {
        throw new RuntimeError("STALE_REVISION", "The local source changed after it was reviewed. Read it again before pushing.")
      }
      const binding = await readBinding(localTarget.file)
      const cloudProfile = target?.profile ?? createProfile!
      const identity = await this.identity(cloudProfile, signal)
      if (binding) {
        if (!target || !sameCloudTarget(binding.cloudTarget, target)) throw new RuntimeError("CONFLICT", "This local file is already linked to another cloud document.")
        await this.assertBinding(binding, target, identity)
      }
      const assets = await this.captureAssets(snapshot.document, localTarget.target, { root: this.root, auth: this.auth, signal, ...(target ? { ownedAssetProfile: target.profile } : binding ? { ownedAssetProfile: binding.cloudTarget.profile } : {}) })
      const portable = imageContentWithDataUrls(snapshot.document, assets)
      const remoteRevision = await documentRevision(portable)
      const data = localBytes(portable)
      const intent: SyncIntent = {
        version: 1, operationId: request.operationId, requestHash, kind: "push", phase: "prepared",
        localTarget: localTarget.target, ...(target ? { cloudTarget: target } : {}), ...(createProfile ? { createProfile } : {}),
        principalId: identity.principalId, apiOrigin: identity.apiOrigin, beforeFileDigest: snapshot.fileDigest ?? null,
        afterFileDigest: snapshot.fileDigest ?? fileDigest(data), document: portable, documentRevision: remoteRevision,
        localRevision: snapshot.revision, ...(expected ? { expectedRevision: expected } : {}), assetIds: assets.map(asset => asset.assetId),
      }
      await saveIntent(localTarget.file, intent)
      const finished = await this.commitPush(localTarget.file, intent, signal)
      return this.pushResult(finished)
    }, abortableOptions(signal))
  }

  private async pushResult(intent: SyncIntent): Promise<{ target: CloudTarget; revision: string; serverVersion: number }> {
    if (intent.resultTarget?.kind !== "cloud" || intent.serverVersion === undefined) throw new RuntimeError("COMMIT_UNKNOWN", "The sync operation is missing its committed cloud result. Retry the same operation ID.", { retryable: true })
    return { target: intent.resultTarget, revision: intent.documentRevision, serverVersion: intent.serverVersion }
  }

  private async commitPush(file: string, intent: SyncIntent, signal?: AbortSignal): Promise<SyncIntent> {
    if (intent.phase === "remote-committed" || intent.phase === "complete") {
      if (intent.phase === "remote-committed") await this.finishPush(file, intent, signal)
      return { ...intent, phase: "complete" }
    }
    const profile = intent.cloudTarget?.profile ?? intent.createProfile
    if (!profile) throw new RuntimeError("STORAGE_UNAVAILABLE", "The push recovery record has no cloud profile.")
    await this.assertIdentity(profile, intent.principalId, intent.apiOrigin, signal)
    checkAbort(signal)
    let result: { target: CloudTarget; revision: string; serverVersion: number }
    try {
      const currentDigest = await this.fileDigestOrNull(file, signal)
      if (currentDigest !== intent.beforeFileDigest) {
        // A previous attempt may have committed remotely before losing its
        // acknowledgment. Consult the durable receipt before rejecting a
        // changed local file, so recovery remains safe and idempotent.
        const receipt = await this.committedPushReceipt(intent, profile, signal)
        if (!receipt) throw new RuntimeError("STALE_REVISION", "The local source changed before the cloud write began. Read it again before pushing.")
        result = receipt
      } else {
        result = intent.cloudTarget
          ? await this.applyExisting(intent, intent.cloudTarget, signal)
          : await this.createCloud(intent, profile, signal)
      }
    } catch (error) {
      if (error instanceof RuntimeError && ["CANCELLED", "TIMEOUT", "STORAGE_UNAVAILABLE", "COMMIT_UNKNOWN"].includes(error.code)) {
        throw new RuntimeError("COMMIT_UNKNOWN", "The cloud write may have completed. Retry sync with the same operation ID to recover its receipt.", { cause: error, retryable: true, details: { operationId: intent.operationId } })
      }
      if (error instanceof RuntimeError && ["CONFLICT", "STALE_REVISION", "OPERATION_ID_REUSED"].includes(error.code)) {
        await saveIntent(file, { ...intent, phase: "conflicted" })
      }
      throw error
    }
    const committed = await saveIntent(file, { ...intent, phase: "remote-committed", resultTarget: result.target, documentRevision: result.revision, serverVersion: result.serverVersion })
    await this.finishPush(file, committed)
    return { ...committed, phase: "complete" }
  }

  private async committedPushReceipt(intent: SyncIntent, profile: string, signal?: AbortSignal): Promise<{ target: CloudTarget; revision: string; serverVersion: number } | null> {
    const target: CloudTarget = intent.cloudTarget ?? { kind: "cloud", profile, documentId: intent.document.id }
    const receipt = await this.cloud.findMutationReceipt(target, intent.operationId, signal)
    if (!receipt) return null

    let expectedHash: string
    if (intent.cloudTarget) {
      const expectation = intent.expectedRevision
      if (!expectation?.revision || !expectation.serverVersion) throw new RuntimeError("STORAGE_UNAVAILABLE", "The push recovery record is missing its cloud revision.")
      const envelope: OperationEnvelope = OPERATION_ENVELOPE_SCHEMA.parse({
        apiVersion: 1,
        operationId: intent.operationId,
        target: intent.cloudTarget,
        expectedRevision: { revision: expectation.revision, serverVersion: expectation.serverVersion },
        operations: [{ name: "replaceDocumentState", args: { state: documentState(intent.document) } }],
      })
      expectedHash = await digest({ ...envelope, target: cloudWireTarget(intent.cloudTarget) })
    } else {
      expectedHash = await digest({ scope: { kind: "cloud", profile: "personal" }, operationId: intent.operationId, document: intent.document })
    }
    if (receipt.operationId !== intent.operationId || receipt.requestHash !== expectedHash) {
      throw new RuntimeError("OPERATION_ID_REUSED", "The cloud operation ID belongs to a different write.")
    }
    const result = receipt.result
    if (!result.ok || result.target.kind !== "cloud" || !sameCloudTarget(result.target, target)) {
      throw new RuntimeError("STORAGE_UNAVAILABLE", "The cloud push receipt is incomplete or belongs to another document.")
    }
    if (!result.writeKnown) throw new RuntimeError("COMMIT_UNKNOWN", "The cloud receipt does not yet confirm a durable write.", { retryable: true })
    if (result.serverVersion === undefined) throw new RuntimeError("STORAGE_UNAVAILABLE", "The cloud push receipt is missing its committed version.")
    const expectedRevision = await documentRevision(intent.document)
    if (result.revision !== expectedRevision) throw new RuntimeError("STORAGE_UNAVAILABLE", "The cloud push receipt does not match the pushed document.")
    return { target, revision: result.revision, serverVersion: result.serverVersion }
  }

  private async applyExisting(intent: SyncIntent, target: CloudTarget, signal?: AbortSignal): Promise<{ target: CloudTarget; revision: string; serverVersion: number }> {
    const expectation = intent.expectedRevision
    if (!expectation?.revision || !expectation.serverVersion) throw new RuntimeError("STORAGE_UNAVAILABLE", "The push recovery record is missing its cloud revision.")
    const envelope: OperationEnvelope = OPERATION_ENVELOPE_SCHEMA.parse({
      apiVersion: 1, operationId: intent.operationId, target,
      expectedRevision: { revision: expectation.revision, serverVersion: expectation.serverVersion },
      operations: [{ name: "replaceDocumentState", args: { state: documentState(intent.document) } }],
    })
    const expectedHash = await digest({ ...envelope, target: cloudWireTarget(target) })
    let outcome = await this.cloud.apply(envelope, signal)
    if (!isCloudResult(outcome) && outcome.error.code === "COMMIT_UNKNOWN") {
      const receipt = await this.cloud.findMutationReceipt(target, intent.operationId).catch(error => { if (error instanceof RuntimeError && error.status === 404) return null; throw error })
      if (receipt) {
        if (receipt.requestHash !== expectedHash) throw new RuntimeError("OPERATION_ID_REUSED", "The cloud operation ID belongs to a different write.")
        outcome = receipt.result
      }
    }
    if (!isCloudResult(outcome)) throw new RuntimeError(outcome.error.code, outcome.error.message, { retryable: outcome.error.retryable, details: outcome.error.details })
    if (!outcome.writeKnown || outcome.target.kind !== "cloud" || !sameCloudTarget(outcome.target, target) || outcome.serverVersion === undefined) {
      throw new RuntimeError("COMMIT_UNKNOWN", "The cloud accepted the write without a complete durable receipt. Retry with the same operation ID.", { retryable: true })
    }
    const expectedDocumentRevision = await documentRevision(intent.document)
    if (outcome.revision !== expectedDocumentRevision) throw new RuntimeError("STORAGE_UNAVAILABLE", "The cloud returned a revision that does not match the pushed document.")
    return { target, revision: outcome.revision, serverVersion: outcome.serverVersion }
  }

  private async createCloud(intent: SyncIntent, profile: string, signal?: AbortSignal): Promise<{ target: CloudTarget; revision: string; serverVersion: number }> {
    const scope = { kind: "cloud" as const, profile }
    const createHash = await digest({ scope: { ...scope, profile: "personal" }, operationId: intent.operationId, document: intent.document })
    try {
      const created = await this.lifecycle.create({ scope, operationId: intent.operationId, document: intent.document, actor: { source: "internal" } }, signal)
      const target = requireCloudTarget(created.target)
      if (created.serverVersion === undefined) throw new RuntimeError("COMMIT_UNKNOWN", "The cloud created the document without a durable version. Retry with the same operation ID.", { retryable: true })
      return { target, revision: created.revision, serverVersion: created.serverVersion }
    } catch (error) {
      if (!(error instanceof RuntimeError) || !["CANCELLED", "TIMEOUT", "STORAGE_UNAVAILABLE", "COMMIT_UNKNOWN"].includes(error.code)) throw error
      const target: CloudTarget = { kind: "cloud", profile, documentId: intent.document.id }
      const receipt = await this.cloud.findMutationReceipt(target, intent.operationId).catch(cause => {
        if (cause instanceof RuntimeError && cause.status === 404) return null
        throw cause
      })
      if (!receipt) throw error
      if (receipt.requestHash !== createHash) throw new RuntimeError("OPERATION_ID_REUSED", "The cloud create operation ID belongs to a different document.")
      const result = receipt.result
      if (!result.ok || result.serverVersion === undefined || result.target?.kind !== "cloud") throw new RuntimeError("STORAGE_UNAVAILABLE", "The cloud create receipt is invalid.")
      return { target: result.target, revision: result.revision, serverVersion: result.serverVersion }
    }
  }

  private async finishPush(file: string, intent: SyncIntent, signal?: AbortSignal): Promise<void> {
    const target = intent.resultTarget && intent.resultTarget.kind === "cloud" ? intent.resultTarget : intent.cloudTarget
    if (!target || intent.serverVersion === undefined) throw new RuntimeError("STORAGE_UNAVAILABLE", "The push recovery record has no committed cloud result.")
    await this.assertIdentity(target.profile, intent.principalId, intent.apiOrigin, signal)
    const binding: SyncBinding = {
      version: 1, cloudTarget: target, principalId: intent.principalId, apiOrigin: intent.apiOrigin,
      baseRevision: intent.documentRevision, serverVersion: intent.serverVersion,
      baseLocalRevision: intent.localRevision, baseFileDigest: intent.beforeFileDigest ?? intent.afterFileDigest,
      updatedAt: new Date().toISOString(),
    }
    await writeBinding(file, binding)
    await saveIntent(file, { ...intent, resultTarget: target, phase: "complete" })
  }

  async status(request: Parameters<SyncServicePort["status"]>[0], signal?: AbortSignal): Promise<SyncStatusResult> {
    const localTarget = await this.localFile(request.localTarget)
    await mkdir(path.dirname(localTarget.file), { recursive: true })
    return withFileLock(localTarget.file, async () => {
      const local = await this.snapshot(localTarget.target, signal)
      const binding = await readBinding(localTarget.file)
      const cloudTarget = request.cloudTarget ?? binding?.cloudTarget
      if (!cloudTarget) return { state: "local-only", localTarget: localTarget.target, ...(local ? { localRevision: local.revision } : {}) }
      const target = requireCloudTarget(cloudTarget)
      if (binding && !sameCloudTarget(binding.cloudTarget, target)) return { state: "conflict", localTarget: localTarget.target, cloudTarget: target, ...(local ? { localRevision: local.revision } : {}), message: "The requested cloud document differs from the file's saved sync link." }
      try {
        const identity = await this.identity(target.profile, signal)
        await this.assertBinding(binding, target, identity)
        const remote = await this.cloud.read(target, undefined, signal)
        if (remote.kind === "not-found") return { state: local ? "local-only" : "remote-only", localTarget: localTarget.target, cloudTarget: target, ...(local ? { localRevision: local.revision } : {}) }
        if (remote.kind !== "found") return { state: "offline", localTarget: localTarget.target, cloudTarget: target, ...(local ? { localRevision: local.revision } : {}), message: "The committed cloud revision is not visible yet." }
        if (!binding) {
          const state = !local ? "remote-only" : "conflict"
          return { state, localTarget: localTarget.target, cloudTarget: target, ...(local ? { localRevision: local.revision } : {}), cloudRevision: remote.snapshot.revision, ...(local ? { message: "The local and cloud files have no shared sync baseline." } : {}) }
        }
        if (!local) return { state: "conflict", localTarget: localTarget.target, cloudTarget: target, cloudRevision: remote.snapshot.revision, message: "The linked local file is missing." }
        const localDigest = local.fileDigest
        const localChanged = localDigest !== binding.baseFileDigest || local.revision !== binding.baseLocalRevision
        const remoteChanged = remote.snapshot.revision !== binding.baseRevision || remote.snapshot.serverVersion !== binding.serverVersion
        const state = localChanged && remoteChanged ? "conflict" : localChanged ? "local-only" : remoteChanged ? "remote-only" : "clean"
        return { state, localTarget: localTarget.target, cloudTarget: target, localRevision: local.revision, cloudRevision: remote.snapshot.revision }
      } catch (error) {
        if (isOffline(error)) return { state: "offline", localTarget: localTarget.target, cloudTarget: target, ...(local ? { localRevision: local.revision } : {}), message: "The cloud sync status is temporarily unavailable." }
        throw error
      }
    }, abortableOptions(signal))
  }

  async resolve(request: Parameters<SyncServicePort["resolve"]>[0], signal?: AbortSignal): Promise<SyncStatusResult> {
    const target = requireCloudTarget(request.cloudTarget)
    assertLocalDigest(request.expectedLocalDigest)
    if (!request.expectedLocalDigest) throw new RuntimeError("INVALID_INPUT", "Conflict resolution requires the observed local file digest.")
    if (request.resolution === "keep-local") {
      if (!request.expectedRevision?.revision || !request.expectedRevision.serverVersion || request.expectedRevision.fileDigest !== undefined) {
        throw new RuntimeError("INVALID_INPUT", "Keeping local changes requires the observed cloud revision and server version.")
      }
      await this.push({ localTarget: request.localTarget, cloudTarget: target, expectedRevision: request.expectedRevision, expectedLocalDigest: request.expectedLocalDigest, operationId: request.operationId }, signal)
    } else {
      const local = await this.localFile(request.localTarget)
      if (request.expectedRevision !== undefined) throw new RuntimeError("INVALID_INPUT", "Keeping the cloud copy does not accept a cloud revision expectation.")
      await this.pullWithLocalExpectation(target, local.target, request.expectedLocalDigest, request.operationId, signal)
    }
    return this.status({ localTarget: request.localTarget, cloudTarget: target }, signal)
  }

  private async pullWithLocalExpectation(target: CloudTarget, localTarget: LocalTarget, expectedLocalDigest: string, operationId: string, signal?: AbortSignal): Promise<void> {
    assertLocalDigest(expectedLocalDigest)
    const local = await this.localFile(localTarget)
    const requestHash = await digest({ action: "resolve-keep-cloud", target, localTarget: local.target.path, expectedLocalDigest })
    await mkdir(path.dirname(local.file), { recursive: true })
    await withFileLock(local.file, async () => {
      const existing = await readOperation(local.file, operationId)
      if (existing) {
        this.assertReplay(existing, requestHash, "pull")
        if (existing.phase === "conflicted") throw new RuntimeError("STALE_REVISION", "The local file changed during conflict resolution. Read it and retry with a new operation ID.")
        if (existing.phase !== "complete") await this.finishPull(local.file, existing, signal)
        return
      }
      await this.assertNoOtherPending(local.file, operationId)
      const actual = await this.fileDigestOrNull(local.file, signal)
      if (!actual || actual !== expectedLocalDigest) throw new RuntimeError("STALE_REVISION", "The local file changed after the conflict was reviewed.")
      const identity = await this.identity(target.profile, signal)
      const binding = await readBinding(local.file)
      await this.assertBinding(binding, target, identity)
      const remote = await this.cloud.read(target, undefined, signal)
      if (remote.kind !== "found" || remote.snapshot.serverVersion === undefined) throw new RuntimeError("TARGET_NOT_FOUND", "The selected cloud document could not be read.")
      const assets = await captureDocumentAssets(remote.snapshot.document, target, { root: this.root, auth: this.auth, signal })
      await cacheDocumentAssets(local.file, remote.snapshot.document, assets, signal)
      const data = localBytes(remote.snapshot.document)
      const intent: SyncIntent = {
        version: 1, operationId, requestHash, kind: "pull", phase: "remote-committed", localTarget: local.target,
        cloudTarget: target, principalId: identity.principalId, apiOrigin: identity.apiOrigin,
        beforeFileDigest: actual, afterFileDigest: fileDigest(data), document: remote.snapshot.document,
        documentRevision: remote.snapshot.revision, localRevision: remote.snapshot.revision, serverVersion: remote.snapshot.serverVersion,
        resultTarget: target, assetIds: assets.map(asset => asset.assetId),
      }
      await saveIntent(local.file, intent)
      await this.finishPull(local.file, intent, signal)
    }, abortableOptions(signal))
  }
}
