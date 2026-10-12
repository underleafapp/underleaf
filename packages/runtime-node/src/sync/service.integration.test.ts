import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createServer, type IncomingMessage, type Server } from "node:http"
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { AddressInfo } from "node:net"
import type { StoredCredential, CredentialStore } from "../auth/credentials"
import { AuthService } from "../auth/service"
import { ProfileStore } from "../auth/profiles"
import { CloudDocuments } from "../cloud/documents"
import { SyncService } from "./service"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { digest, documentRevision } from "@underleaf/document-core/digest"
import { fileDigest, writeAtomicFile } from "../files/io"
import { readCachedAssets } from "../assets/cache"
import { captureDocumentAssets } from "../assets/capture"
import { RuntimeError } from "../errors"

class MemoryCredentials implements CredentialStore {
  private readonly values = new Map<string, StoredCredential>()
  get(profile: string) { return Promise.resolve(this.values.get(profile) ?? null) }
  async set(profile: string, value: StoredCredential) { this.values.set(profile, value) }
  async delete(profile: string) { this.values.delete(profile) }
}

interface RemoteRecord { document: UnderleafDocument; version: number }
interface Receipt { operationId: string; requestHash: string; recordedAt: string; result: Record<string, unknown> }
let work: string
let root: string
let server: Server
let baseUrl: string
let document: UnderleafDocument
let target: { kind: "cloud"; profile: string; documentId: string }
let credentials: MemoryCredentials
let auth: AuthService
let service: SyncService
let remote: Map<string, RemoteRecord>
let receipts: Map<string, Receipt>
let loseNextAcknowledgment: boolean

function fixtureDocument(id: string, text: string, imageUrl?: string): UnderleafDocument {
  return UNDERLEAF_DOCUMENT_SCHEMA.parse({
    version: 2, schemaRevision: 2, id, title: "Sync fixture",
    content: [
      { id: "paragraph", type: "p", children: [{ text }] },
      ...(imageUrl ? [{ id: "image", type: "img", url: imageUrl, children: [{ text: "" }] }] : []),
    ],
    variables: [], publishing: {}, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  })
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk))
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>
}

function reply(response: import("node:http").ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
  response.end(JSON.stringify(value))
}

function error(status: number, code: string, message: string, retryable = false): Record<string, unknown> {
  return { error: { code, message, retryable } }
}

async function handler(request: IncomingMessage, response: import("node:http").ServerResponse): Promise<void> {
  if (request.headers.authorization !== "Bearer test-access") return reply(response, 401, error(401, "AUTH_REQUIRED", "Missing credentials"))
  const url = new URL(request.url ?? "/", baseUrl)
  const draftMatch = /^\/api\/drafts\/([^/]+)$/.exec(url.pathname)
  if (request.method === "GET" && draftMatch) {
    const record = remote.get(decodeURIComponent(draftMatch[1]!))
    return record ? reply(response, 200, { ...record.document, _version: record.version }) : reply(response, 404, error(404, "TARGET_NOT_FOUND", "Not found"))
  }
  const receiptMatch = /^\/api\/agent\/operations\/([^/]+)$/.exec(url.pathname)
  if (request.method === "GET" && receiptMatch) {
    expect(url.searchParams.get("profile")).toBe("personal")
    const receipt = receipts.get(decodeURIComponent(receiptMatch[1]!))
    return receipt ? reply(response, 200, receipt) : reply(response, 404, error(404, "TARGET_NOT_FOUND", "Not found"))
  }
  const wireTarget = { ...target, profile: "personal" }
  const operationMatch = /^\/api\/agent\/documents\/([^/]+)\/operations$/.exec(url.pathname)
  if (request.method === "POST" && operationMatch) {
    const envelope = await readJson(request)
    expect(envelope.target).toEqual(wireTarget)
    const opId = String(envelope.operationId)
    const prior = receipts.get(opId)
    if (prior) return reply(response, 200, prior.result)
    const id = decodeURIComponent(operationMatch[1]!)
    const current = remote.get(id)
    const expected = envelope.expectedRevision as { revision?: string; serverVersion?: number }
    const currentRevision = current ? await documentRevision(current.document) : ""
    if (!current || expected.revision !== currentRevision || expected.serverVersion !== current.version) {
      return reply(response, 200, { apiVersion: 1, ok: false, operationId: opId, target: wireTarget, error: { code: "STALE_REVISION", message: "Cloud document changed", retryable: false } })
    }
    const operation = (envelope.operations as Array<{ name: string; args: Record<string, unknown> }>)[0]
    if (operation?.name !== "replaceDocumentState") return reply(response, 400, error(400, "INVALID_INPUT", "Unsupported operation"))
    const state = operation.args.state as Pick<UnderleafDocument, "content" | "title" | "publishing" | "variables">
    const next = UNDERLEAF_DOCUMENT_SCHEMA.parse({ ...current.document, ...state, updatedAt: "2026-01-02T00:00:00.000Z" })
    const version = current.version + 1
    remote.set(id, { document: next, version })
    const result = { apiVersion: 1, ok: true, operationId: opId, target: wireTarget, applied: true, persisted: true, writeKnown: true, revision: await documentRevision(next), serverVersion: version, changes: { inserted: [], updated: [], removed: [] }, diagnostics: [] }
    const receipt: Receipt = { operationId: opId, requestHash: await digest(envelope), recordedAt: new Date().toISOString(), result }
    receipts.set(opId, receipt)
    if (loseNextAcknowledgment) {
      loseNextAcknowledgment = false
      return reply(response, 503, error(503, "STORAGE_UNAVAILABLE", "The write committed but its acknowledgment was lost", true))
    }
    return reply(response, 200, result)
  }
  if (request.method === "POST" && url.pathname === "/api/agent/documents") {
    const body = await readJson(request)
    const opId = String(body.operationId)
    const scope = body.scope as { kind: "cloud"; profile: string }
    expect(scope).toEqual({ kind: "cloud", profile: "personal" })
    const created = UNDERLEAF_DOCUMENT_SCHEMA.parse(body.document)
    const createdTarget = { kind: "cloud" as const, profile: scope.profile, documentId: created.id }
    const requestHash = await digest({ scope, operationId: opId, document: created })
    const result = { apiVersion: 1, ok: true, operationId: opId, target: createdTarget, applied: true, persisted: true, writeKnown: true, revision: await documentRevision(created), serverVersion: 1, changes: { inserted: [], updated: [], removed: [] }, diagnostics: [] }
    remote.set(created.id, { document: created, version: 1 })
    receipts.set(opId, { operationId: opId, requestHash, recordedAt: new Date().toISOString(), result })
    if (loseNextAcknowledgment) {
      loseNextAcknowledgment = false
      return reply(response, 503, error(503, "STORAGE_UNAVAILABLE", "The create committed but its acknowledgment was lost", true))
    }
    return reply(response, 200, result)
  }
  return reply(response, 404, error(404, "TARGET_NOT_FOUND", "Unknown route"))
}

async function listen(value: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    value.once("error", reject)
    value.listen(0, "127.0.0.1", () => resolve())
  })
  const address = value.address() as AddressInfo
  return `http://127.0.0.1:${address.port}`
}

function storedCredential(userId = "user-1"): StoredCredential {
  return {
    accessToken: "test-access", tokenType: "Bearer", expiresIn: 3600, refreshToken: "test-refresh", scope: "documents:read documents:write",
    grant: { id: "grant-1", name: "Test" }, user: { id: userId, email: `${userId}@example.test`, name: "Test User" }, expiresAt: Date.now() + 3_600_000,
  }
}

beforeEach(async () => {
  work = await realpath(await mkdtemp(path.join(tmpdir(), "underleaf-sync-integration-")))
  root = path.join(work, "project")
  await mkdir(root, { recursive: true })
  remote = new Map()
  receipts = new Map()
  loseNextAcknowledgment = false
  target = { kind: "cloud", profile: "fixture", documentId: "cloud-document" }
  document = fixtureDocument(target.documentId, "authoritative cloud copy")
  remote.set(target.documentId, { document, version: 1 })
  server = createServer((request, response) => { void handler(request, response).catch(() => reply(response, 500, error(500, "INTERNAL", "Fixture failed"))) })
  baseUrl = await listen(server)
  credentials = new MemoryCredentials()
  await credentials.set("fixture", storedCredential())
  const profiles = new ProfileStore(path.join(work, "config"))
  await profiles.save({ name: "fixture", apiUrl: baseUrl })
  auth = new AuthService({ credentials, profiles })
  service = new SyncService(root, new CloudDocuments(auth))
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>(resolve => server.close(() => resolve()))
  await rm(work, { recursive: true, force: true })
})

describe("node sync against an authoritative HTTP fixture and real files", () => {
  it("pulls the committed V2 snapshot and keeps its image bytes available offline", async () => {
    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])
    document = fixtureDocument(target.documentId, "cloud with image", `data:image/png;base64,${Buffer.from(png).toString("base64")}`)
    remote.set(target.documentId, { document, version: 3 })
    const result = await service.pull({ cloudTarget: target, destinationPath: "pulled.underleaf", operationId: "pull-1" })
    expect(result).toMatchObject({ target: { kind: "local", path: path.join(root, "pulled.underleaf") }, revision: await documentRevision(document) })
    expect(JSON.parse(await readFile(path.join(root, "pulled.underleaf"), "utf8")).id).toBe(document.id)
    const cached = await readCachedAssets(root, path.join(root, "pulled.underleaf"), document)
    expect(Array.from(cached.get("image")?.bytes ?? [])).toEqual(Array.from(png))
    await new Promise<void>(resolve => server.close(() => resolve()))
    const offline = await captureDocumentAssets(document, { kind: "local", path: "pulled.underleaf" }, { root, auth })
    expect(Array.from(offline[0]?.bytes ?? [])).toEqual(Array.from(png))
  })

  it("recovers a lost cloud acknowledgment from the authoritative receipt and replays safely", async () => {
    const local = fixtureDocument("local-document", "new local content")
    const localFile = path.join(root, "local.underleaf")
    await writeAtomicFile(localFile, new TextEncoder().encode(JSON.stringify(local)))
    loseNextAcknowledgment = true
    const request = { localTarget: { kind: "local" as const, path: localFile }, cloudTarget: target, expectedRevision: { revision: await documentRevision(document), serverVersion: 1 }, operationId: "push-1" }
    const first = await service.push(request)
    expect(first).toMatchObject({ target, serverVersion: 2 })
    const committed = remote.get(target.documentId)
    expect(committed?.document.content).toEqual(local.content)
    expect(await service.push(request)).toEqual(first)
    expect((await service.status({ localTarget: request.localTarget, cloudTarget: target })).state).toBe("clean")
  })

  it("recovers a lost create acknowledgement while retaining the named connection profile", async () => {
    const local = fixtureDocument("local-new-cloud", "new cloud content")
    const localFile = path.join(root, "new-cloud.underleaf")
    await writeAtomicFile(localFile, new TextEncoder().encode(JSON.stringify(local)))
    loseNextAcknowledgment = true
    const request = { localTarget: { kind: "local" as const, path: localFile }, createAt: { profile: "fixture" }, operationId: "push-create-lost" }
    const first = await service.push(request)
    expect(first).toMatchObject({ target: { kind: "cloud", profile: "fixture", documentId: local.id }, serverVersion: 1 })
    expect(await service.push(request)).toEqual(first)
    expect(remote.get(local.id)?.document.content).toEqual(local.content)
    expect((await service.status({ localTarget: request.localTarget })).state).toBe("clean")
  })

  it("binds saved sync links to both account identity and cloud target", async () => {
    const localPath = path.join(root, "linked.underleaf")
    const pulled = await service.pull({ cloudTarget: target, destinationPath: localPath, operationId: "pull-bind" })
    await credentials.set("fixture", storedCredential("different-user"))
    await expect(service.status({ localTarget: pulled.target, cloudTarget: target })).rejects.toMatchObject({ code: "FORBIDDEN" })
    await credentials.set("fixture", storedCredential())
    await expect(service.push({ localTarget: pulled.target, cloudTarget: { ...target, documentId: "other-document" }, expectedRevision: { revision: await documentRevision(document), serverVersion: 1 }, operationId: "wrong-target" })).rejects.toMatchObject({ code: "CONFLICT" })
  })

  it("checks the reviewed local digest under the pull lock before keeping the cloud copy", async () => {
    const localPath = path.join(root, "racing.underleaf")
    await service.pull({ cloudTarget: target, destinationPath: localPath, operationId: "pull-race-base" })
    const observed = fileDigest(await readFile(localPath))
    await writeFile(localPath, `${await readFile(localPath, "utf8")}\nexternal edit`)
    await expect(service.resolve({
      localTarget: { kind: "local", path: localPath }, cloudTarget: target, resolution: "keep-cloud",
      expectedLocalDigest: observed, operationId: "resolve-race",
    })).rejects.toMatchObject({ code: "STALE_REVISION" })
  })

  it("rejects a changed local source before a reviewed keep-local sync can commit", async () => {
    const localPath = path.join(root, "reviewed-source.underleaf")
    const initial = fixtureDocument("local-reviewed", "reviewed content")
    const initialBytes = new TextEncoder().encode(JSON.stringify(initial))
    await writeAtomicFile(localPath, initialBytes)
    await writeAtomicFile(localPath, new TextEncoder().encode(JSON.stringify(fixtureDocument(initial.id, "changed after review"))), { overwrite: true })

    await expect(service.resolve({
      localTarget: { kind: "local", path: localPath },
      cloudTarget: target,
      resolution: "keep-local",
      expectedRevision: { revision: await documentRevision(document), serverVersion: 1 },
      expectedLocalDigest: fileDigest(initialBytes),
      operationId: "resolve-local-race",
    })).rejects.toMatchObject({ code: "STALE_REVISION" })
    expect(remote.get(target.documentId)?.document).toEqual(document)
    expect(receipts.has("resolve-local-race")).toBe(false)
  })

  it("does not overwrite a newer local file when recovering an interrupted pull", async () => {
    const localPath = path.join(root, "interrupted.underleaf")
    const initial = fixtureDocument("local-before-pull", "before")
    const initialBytes = new TextEncoder().encode(JSON.stringify(initial))
    await writeAtomicFile(localPath, initialBytes)
    const targetDoc = fixtureDocument(target.documentId, "remote after local baseline")
    remote.set(target.documentId, { document: targetDoc, version: 2 })
    const request = { cloudTarget: target, destinationPath: localPath, operationId: "pull-interrupt", overwrite: true }
    await service.pull(request)
    const journalPath = path.join(root, `.${path.basename(localPath)}.sync`, `${fileDigest(new TextEncoder().encode(request.operationId))}.json`)
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as { phase: string; beforeFileDigest: string | null }
    journal.phase = "remote-committed"
    await writeFile(journalPath, JSON.stringify(journal))
    await writeFile(localPath, JSON.stringify(initial))
    const external = fixtureDocument("external-edit", "external writer")
    await writeFile(localPath, JSON.stringify(external))
    await expect(service.pull(request)).rejects.toMatchObject({ code: "STALE_REVISION" })
    expect(JSON.parse(await readFile(localPath, "utf8")).id).toBe("external-edit")
  })

  it("rejects an operation ID reused with a different sync request", async () => {
    const local = fixtureDocument("local-reused", "local")
    const localFile = path.join(root, "reuse.underleaf")
    await writeAtomicFile(localFile, new TextEncoder().encode(JSON.stringify(local)))
    const request = { localTarget: { kind: "local" as const, path: localFile }, cloudTarget: target, expectedRevision: { revision: await documentRevision(document), serverVersion: 1 }, operationId: "same-id" }
    await service.push(request)
    await expect(service.push({ ...request, cloudTarget: { ...target, documentId: "other" } })).rejects.toBeInstanceOf(RuntimeError)
  })
})
