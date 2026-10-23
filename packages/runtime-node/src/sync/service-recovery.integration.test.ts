import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { MutationReceipt, RepositoryReadOutcome } from "@underleaf/application-core/documents"
import type { OperationEnvelope } from "@underleaf/contracts/agent/operations"
import type { OperationResult } from "@underleaf/contracts/agent/results"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { digest, documentRevision } from "@underleaf/document-core/digest"
import type { StoredCredential, CredentialStore } from "../auth/credentials"
import { AuthService } from "../auth/service"
import { ProfileStore } from "../auth/profiles"
import { CloudDocuments } from "../cloud/documents"
import { cloudWireTarget } from "../cloud/targets"
import { RuntimeError } from "../errors"
import { writeAtomicFile } from "../files/io"
import { captureDocumentAssets } from "../assets/capture"
import { intentPath } from "./journal"
import { SyncService } from "./service"

class MemoryCredentials implements CredentialStore {
  private readonly values = new Map<string, StoredCredential>()
  get(profile: string) { return Promise.resolve(this.values.get(profile) ?? null) }
  async set(profile: string, value: StoredCredential) { this.values.set(profile, value) }
  async delete(profile: string) { this.values.delete(profile) }
}

interface RemoteRecord { document: UnderleafDocument; version: number }

class MemoryCloudDocuments extends CloudDocuments {
  readonly remote = new Map<string, RemoteRecord>()
  readonly receipts = new Map<string, MutationReceipt>()
  loseNextAcknowledgment = false
  failNextReceiptLookup = false
  afterCommit: (() => Promise<void>) | undefined

  constructor(auth: AuthService, target: Extract<DocumentTarget, { kind: "cloud" }>, document: UnderleafDocument) {
    super(auth)
    this.remote.set(target.documentId, { document, version: 1 })
  }

  override async read(target: DocumentTarget): Promise<RepositoryReadOutcome> {
    if (target.kind !== "cloud") throw new RuntimeError("WRONG_TARGET", "Expected a cloud target.")
    const record = this.remote.get(target.documentId)
    if (!record) return { kind: "not-found" }
    return {
      kind: "found",
      snapshot: {
        target,
        document: record.document,
        revision: await documentRevision(record.document),
        serverVersion: record.version,
        writable: true,
      },
    }
  }

  override async apply(envelope: OperationEnvelope): Promise<OperationResult> {
    if (envelope.target.kind !== "cloud") throw new RuntimeError("WRONG_TARGET", "Expected a cloud target.")
    const previous = this.receipts.get(envelope.operationId)
    if (previous) return previous.result

    const target = envelope.target
    const current = this.remote.get(target.documentId)
    if (!current || envelope.expectedRevision.revision !== await documentRevision(current.document) || envelope.expectedRevision.serverVersion !== current.version) {
      return {
        apiVersion: 1,
        ok: false,
        operationId: envelope.operationId,
        target,
        error: { code: "STALE_REVISION", message: "The cloud document changed.", retryable: false },
      }
    }
    const operation = envelope.operations[0]
    if (operation?.name !== "replaceDocumentState") throw new RuntimeError("INVALID_INPUT", "Unsupported test operation.")
    const state = operation.args.state as Pick<UnderleafDocument, "content" | "title" | "publishing" | "variables">
    const next = UNDERLEAF_DOCUMENT_SCHEMA.parse({ ...current.document, ...state, updatedAt: "2026-01-02T00:00:00.000Z" })
    const version = current.version + 1
    this.remote.set(target.documentId, { document: next, version })
    const result: OperationResult = {
      apiVersion: 1,
      ok: true,
      operationId: envelope.operationId,
      target,
      applied: true,
      persisted: true,
      writeKnown: true,
      revision: await documentRevision(next),
      serverVersion: version,
      changes: { inserted: [], updated: [], removed: [] },
      diagnostics: [],
    }
    if (!result.ok) throw new Error("Expected a successful in-memory cloud result.")
    this.receipts.set(envelope.operationId, {
      operationId: envelope.operationId,
      requestHash: await digest({ ...envelope, target: cloudWireTarget(target) }),
      result,
      recordedAt: new Date().toISOString(),
    })

    const hook = this.afterCommit
    this.afterCommit = undefined
    await hook?.()
    if (this.loseNextAcknowledgment) {
      this.loseNextAcknowledgment = false
      return {
        apiVersion: 1,
        ok: false,
        operationId: envelope.operationId,
        target,
        error: { code: "COMMIT_UNKNOWN", message: "The write committed but its acknowledgment was lost.", retryable: true },
      }
    }
    return result
  }

  override async findMutationReceipt(_target: DocumentTarget, operationId: string): Promise<MutationReceipt | null> {
    if (this.failNextReceiptLookup) {
      this.failNextReceiptLookup = false
      throw new RuntimeError("STORAGE_UNAVAILABLE", "Receipt lookup is temporarily unavailable.", { retryable: true })
    }
    return this.receipts.get(operationId) ?? null
  }
}

function fixtureDocument(id: string, text: string): UnderleafDocument {
  return UNDERLEAF_DOCUMENT_SCHEMA.parse({
    version: 2,
    schemaRevision: 2,
    id,
    title: "Sync recovery fixture",
    content: [{ id: "paragraph", type: "p", children: [{ text }] }],
    variables: [],
    publishing: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  })
}

function storedCredential(): StoredCredential {
  return {
    accessToken: "in-memory-token",
    tokenType: "Bearer",
    expiresIn: 3600,
    refreshToken: "in-memory-refresh",
    scope: "documents:read documents:write",
    grant: { id: "grant-1", name: "Test" },
    user: { id: "user-1", email: "user-1@example.test", name: "Test User" },
    expiresAt: Date.now() + 3_600_000,
  }
}

let work: string
let root: string
let localFile: string
let auth: AuthService
let cloud: MemoryCloudDocuments
let service: SyncService
let target: Extract<DocumentTarget, { kind: "cloud" }>
let remoteDocument: UnderleafDocument

beforeEach(async () => {
  work = await realpath(await mkdtemp(path.join(tmpdir(), "underleaf-sync-recovery-")))
  root = path.join(work, "project")
  await mkdir(root, { recursive: true })
  localFile = path.join(root, "local.underleaf")
  target = { kind: "cloud", profile: "fixture", documentId: "cloud-document" }
  remoteDocument = fixtureDocument(target.documentId, "authoritative cloud copy")

  const credentials = new MemoryCredentials()
  await credentials.set("fixture", storedCredential())
  const profiles = new ProfileStore(path.join(work, "config"))
  await profiles.save({ name: "fixture", apiUrl: "https://api.example.test" })
  auth = new AuthService({ credentials, profiles })
  cloud = new MemoryCloudDocuments(auth, target, remoteDocument)
  service = new SyncService(root, cloud)
})

afterEach(async () => {
  await rm(work, { recursive: true, force: true })
})

describe("sync recovery with in-memory cloud and real local files", () => {
  it("rejects a snapshot when the local file changes during asset capture", async () => {
    const initial = fixtureDocument("local-capture-race", "captured content")
    await writeAtomicFile(localFile, new TextEncoder().encode(JSON.stringify(initial)))

    let startCapture!: () => void
    let releaseCapture!: () => void
    const captureStarted = new Promise<void>(resolve => { startCapture = resolve })
    const captureGate = new Promise<void>(resolve => { releaseCapture = resolve })
    class PausingSyncService extends SyncService {
      protected override async captureAssets(...args: Parameters<typeof captureDocumentAssets>) {
        startCapture()
        await captureGate
        return super.captureAssets(...args)
      }
    }

    const guarded = new PausingSyncService(root, cloud)
    const operationId = "push-capture-race"
    const request = {
      localTarget: { kind: "local" as const, path: localFile },
      cloudTarget: target,
      expectedRevision: { revision: await documentRevision(remoteDocument), serverVersion: 1 },
      operationId,
    }
    const pending = guarded.push(request)
    await captureStarted
    const newer = fixtureDocument(initial.id, "edited during capture")
    await writeFile(localFile, JSON.stringify(newer))
    releaseCapture()

    await expect(pending).rejects.toMatchObject({ code: "STALE_REVISION" })
    expect(cloud.receipts.has(operationId)).toBe(false)
    expect(cloud.remote.get(target.documentId)?.document).toEqual(remoteDocument)
    expect(JSON.parse(await readFile(localFile, "utf8")).content[0]?.children[0]?.text).toBe("edited during capture")
  })

  it("rejects an unknown-write receipt, then recovers the confirmed commit after the local file changes", async () => {
    const local = fixtureDocument("local-unknown-receipt", "content sent to cloud")
    await writeAtomicFile(localFile, new TextEncoder().encode(JSON.stringify(local)))
    const request = {
      localTarget: { kind: "local" as const, path: localFile },
      cloudTarget: target,
      expectedRevision: { revision: await documentRevision(remoteDocument), serverVersion: 1 },
      operationId: "push-unknown-receipt",
    }
    const committed = await service.push(request)
    const journalFile = intentPath(localFile, request.operationId)
    const journal = JSON.parse(await readFile(journalFile, "utf8")) as { phase: string }
    journal.phase = "prepared"
    await writeAtomicFile(journalFile, new TextEncoder().encode(JSON.stringify(journal)), { overwrite: true })
    const receipt = cloud.receipts.get(request.operationId)
    if (!receipt) throw new Error("Missing in-memory cloud operation receipt")
    if (!receipt.result.ok) throw new Error("Expected a committed in-memory cloud receipt")
    receipt.result.writeKnown = false
    await writeFile(localFile, JSON.stringify(fixtureDocument(local.id, "new local edit")))

    await expect(service.push(request)).rejects.toMatchObject({ code: "COMMIT_UNKNOWN" })

    receipt.result.writeKnown = true
    await expect(service.push(request)).resolves.toEqual(committed)
    expect((await service.status({ localTarget: request.localTarget, cloudTarget: target })).state).toBe("local-only")
  })

  it("recovers a prior cloud commit after a lost acknowledgment and failed first receipt lookup", async () => {
    const local = fixtureDocument("local-lost-ack", "content sent to cloud")
    await writeAtomicFile(localFile, new TextEncoder().encode(JSON.stringify(local)))
    const request = {
      localTarget: { kind: "local" as const, path: localFile },
      cloudTarget: target,
      expectedRevision: { revision: await documentRevision(remoteDocument), serverVersion: 1 },
      operationId: "push-lost-ack",
    }
    const newer = fixtureDocument(local.id, "external edit after cloud commit")
    cloud.loseNextAcknowledgment = true
    cloud.failNextReceiptLookup = true
    cloud.afterCommit = async () => { await writeFile(localFile, JSON.stringify(newer)) }

    await expect(service.push(request)).rejects.toMatchObject({ code: "COMMIT_UNKNOWN" })
    expect(cloud.remote.get(target.documentId)?.document.content).toEqual(local.content)
    expect(JSON.parse(await readFile(localFile, "utf8")).content[0]?.children[0]?.text).toBe("external edit after cloud commit")

    const recovered = await service.push(request)
    expect(recovered).toMatchObject({ target, serverVersion: 2 })
    expect(cloud.remote.get(target.documentId)?.document.content).toEqual(local.content)
    expect((await service.status({ localTarget: request.localTarget, cloudTarget: target })).state).toBe("local-only")
  })
})
