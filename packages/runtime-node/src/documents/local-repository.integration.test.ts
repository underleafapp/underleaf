import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtemp, readFile, rm, writeFile, readdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { createDocumentOperationService } from "@underleaf/application-core/operations"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { fileDigest, nodeAtomicFilePublishPort, writeAtomicFile, type AtomicFilePublishPort } from "../files/io"
import { LocalDocumentRepository } from "./local-repository"

let root: string
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), "underleaf-local-test-")) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })
async function fixture(filePublisher?: AtomicFilePublishPort) {
  const target = { kind: "local" as const, path: "draft.underleaf" }
  const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({ version: 2, schemaRevision: 2, id: "native", title: "Draft", content: [{ id: "p", type: "p", children: [{ text: "Before" }] }], createdAt: "2026-10-11", updatedAt: "2026-10-11" })
  await writeAtomicFile(path.join(root, target.path), new TextEncoder().encode(JSON.stringify(document)))
  const repository = new LocalDocumentRepository(root, filePublisher)
  const snapshot = await repository.read(target)
  if (snapshot.kind !== "found") throw new Error("Fixture read failed")
  const envelope = { apiVersion: 1 as const, operationId: "operation-1", target, expectedRevision: { fileDigest: snapshot.snapshot.fileDigest }, operations: [{ name: "setText", args: { nodeId: "p", path: [0], text: "After" } }] }
  return { target, repository, service: createDocumentOperationService({ repository }), envelope }
}
describe("local operation persistence with real files", () => {
  it("commits and replays an acknowledged request exactly once", async () => {
    const { target, repository, service, envelope } = await fixture()
    const first = await service.apply(envelope, { source: "cli" })
    expect(first).toMatchObject({ ok: true, persisted: true, writeKnown: true, target })
    const stored = await readFile(path.join(root, target.path), "utf8")
    expect(await service.apply(envelope, { source: "mcp" })).toEqual(first)
    expect(await readFile(path.join(root, target.path), "utf8")).toBe(stored)
    expect(await repository.findMutationReceipt(target, envelope.operationId)).toMatchObject({ result: first })
    expect(JSON.parse(stored).content[0].children[0].text).toBe("After")
  })
  it("serializes concurrent writers and keeps both when they change different things", async () => {
    const { service, envelope } = await fixture()
    const results = await Promise.all([
      service.apply(envelope, { source: "cli" }),
      service.apply({ ...envelope, operationId: "operation-2", operations: [{ name: "setTitle", args: { title: "Competing" } }] }, { source: "mcp" }),
    ])
    expect(results.filter(result => result.ok)).toHaveLength(2)
    const stored = JSON.parse(await readFile(path.join(root, "draft.underleaf"), "utf8"))
    expect(stored.title).toBe("Competing")
    expect(stored.content[0].children[0].text).toBe("After")
    expect(results.some(result => result.ok && result.diagnostics.some(item => item.code === "revision-merged"))).toBe(true)
  })
  it("rejects the stale writer when both change the same block, and names it", async () => {
    const { service, envelope } = await fixture()
    const results = await Promise.all([
      service.apply(envelope, { source: "cli" }),
      service.apply({ ...envelope, operationId: "operation-2", operations: [{ name: "setText", args: { nodeId: "p", path: [0], text: "Competing" } }] }, { source: "mcp" }),
    ])
    expect(results.filter(result => result.ok)).toHaveLength(1)
    expect(results.filter(result => !result.ok)).toMatchObject([{ error: { code: "STALE_REVISION", details: { conflictingBlocks: ["p"] } } }])
  })
  it("rejects a stale write when the revision it was made against is not in history", async () => {
    const { service, envelope } = await fixture()
    const result = await service.apply({ ...envelope, expectedRevision: { fileDigest: "0".repeat(64) } }, { source: "cli" })
    expect(result).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } })
    expect(JSON.parse(await readFile(path.join(root, "draft.underleaf"), "utf8")).content[0].children[0].text).toBe("Before")
  })
  it("recovers a crash after replacement but before the final receipt write", async () => {
    const { target, service, envelope, repository } = await fixture()
    const result = await service.apply(envelope, { source: "cli" })
    if (!result.ok) throw new Error(result.error.message)
    const journalDirectory = path.join(root, `.${target.path}.operations`)
    const journalFile = path.join(journalDirectory, (await readdir(journalDirectory))[0])
    const journal = JSON.parse(await readFile(journalFile, "utf8"))
    journal.receipt.result.persisted = false; journal.receipt.result.writeKnown = false
    await writeFile(journalFile, JSON.stringify(journal))
    expect(await repository.findMutationReceipt(target, envelope.operationId)).toMatchObject({ result: { persisted: true, writeKnown: true, fileDigest: fileDigest(await readFile(path.join(root, target.path))) } })
    expect(await service.apply(envelope, { source: "mcp" })).toEqual(result)
  })
  it("rejects reused IDs with a different payload and leaves native content intact", async () => {
    const { service, envelope } = await fixture()
    await service.apply(envelope, { source: "cli" })
    const result = await service.apply({ ...envelope, operations: [{ name: "setTitle", args: { title: "Unexpected" } }] }, { source: "cli" })
    expect(result).toMatchObject({ ok: false, error: { code: "OPERATION_ID_REUSED" } })
    expect(JSON.parse(await readFile(path.join(root, "draft.underleaf"), "utf8")).title).toBe("Draft")
  })
  it("detects edits from an external writer even if the native content revision matches", async () => {
    const { service, envelope } = await fixture()
    const file = path.join(root, "draft.underleaf")
    await writeFile(file, `${await readFile(file, "utf8")}\n`)
    expect(await service.apply(envelope, { source: "cli" })).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } })
  })
  it("clears a pending receipt when an external writer wins the publish CAS", async () => {
    let interrupted = false
    const publisher: AtomicFilePublishPort = {
      async publishFileUnderLock(file, bytes, options) {
        if (!interrupted) {
          interrupted = true
          const externalDocument = UNDERLEAF_DOCUMENT_SCHEMA.parse({
            ...JSON.parse(await readFile(file, "utf8")),
            title: "External writer",
          })
          await writeFile(file, `${JSON.stringify(externalDocument, null, 2)}\n`, "utf8")
        }
        return nodeAtomicFilePublishPort.publishFileUnderLock(file, bytes, options)
      },
    }
    const { target, repository, service, envelope } = await fixture(publisher)
    const file = path.join(root, target.path)
    const result = await service.apply(envelope, { source: "cli" })

    expect(interrupted).toBe(true)
    expect(result).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } })
    expect(await repository.findMutationReceipt(target, envelope.operationId)).toBeNull()
    expect(await service.apply(envelope, { source: "cli" })).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } })
    expect(JSON.parse(await readFile(file, "utf8")).title).toBe("External writer")
  })
})
