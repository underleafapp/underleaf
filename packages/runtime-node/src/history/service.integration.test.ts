import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { createDocumentOperationService } from "@underleaf/application-core/operations"
import { LocalDocumentRepository } from "../documents/local-repository"
import { AuthService } from "../auth/service"
import { HistoryService } from "./service"

let root: string
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), "underleaf-history-")) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })
async function fixture() {
  const target = { kind: "local" as const, path: "Report with spaces.underleaf" }
  const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({ version: 2, schemaRevision: 2, id: "report", title: "Report", content: [{ id: "p", type: "p", children: [{ text: "Before" }] }], publishing: { fontFamily: "inter" }, variables: [{ key: "name", value: "Original" }], createdAt: "2026-10-11", updatedAt: "2026-10-11" })
  await writeFile(path.join(root, target.path), JSON.stringify(document))
  const repository = new LocalDocumentRepository(root)
  const operations = createDocumentOperationService({ repository })
  const history = new HistoryService(root, repository, operations, new AuthService())
  const current = await repository.read(target)
  if (current.kind !== "found") throw new Error("Missing fixture")
  return { target, document, repository, operations, history, expectedRevision: { fileDigest: current.snapshot.fileDigest } }
}
const actor = { source: "mcp" as const, principalId: "local-user" }
describe("native history shared with desktop", () => {
  it("snapshots once, diffs native state, and restores under a new guarded revision", async () => {
    const { target, document, repository, operations, history, expectedRevision } = await fixture()
    const request = { target, expectedRevision, operationId: "snapshot", reason: "Before changes" }
    const snapshot = await history.create(request, actor)
    expect(await history.create(request, actor)).toEqual(snapshot)
    expect(snapshot.actor).toEqual(actor)
    expect(JSON.parse(await readFile(path.join(root, `${target.path}.versions`), "utf8"))).toHaveLength(1)
    const changed = await operations.apply({ apiVersion: 1, target, expectedRevision, operationId: "change", operations: [{ name: "setText", args: { nodeId: "p", path: [0], text: "Changed" } }] }, actor)
    expect(changed.ok).toBe(true)
    expect(await history.diff({ target, fromSnapshotId: snapshot.snapshotId })).toMatchObject({ changes: { updated: ["p"] } })
    const current = await repository.read(target)
    if (current.kind !== "found") throw new Error("Missing current document")
    const restored = await history.restore({ target, snapshotId: snapshot.snapshotId, expectedRevision: { fileDigest: current.snapshot.fileDigest }, operationId: "restore" }, actor)
    expect(restored).toMatchObject({ ok: true, persisted: true, writeKnown: true })
    const read = await repository.read(target)
    if (read.kind !== "found") throw new Error("Missing restored document")
    expect(read.snapshot.document.content).toEqual(document.content)
    expect(read.snapshot.document.variables).toEqual(document.variables)
  })
  it("serializes same-ID snapshots and rejects different arguments during a race", async () => {
    const { history, target, expectedRevision } = await fixture()
    const outcomes = await Promise.allSettled([
      history.create({ target, expectedRevision, operationId: "same-id", reason: "One" }, actor),
      history.create({ target, expectedRevision, operationId: "same-id", reason: "Two" }, actor),
    ])
    expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1)
    expect(outcomes.find(result => result.status === "rejected")).toMatchObject({ reason: { code: "OPERATION_ID_REUSED" } })
  })
  it("reads bounded native state and reports an oversized item without a stalled cursor", async () => {
    const { target, document, history, repository } = await fixture()
    document.content[0].children = [{ text: "x".repeat(10_000) }]
    await writeFile(path.join(root, target.path), JSON.stringify(document))
    const current = await repository.read(target)
    if (current.kind !== "found") throw new Error("Missing document")
    const snapshot = await history.create({ target, expectedRevision: { fileDigest: current.snapshot.fileDigest }, operationId: "large" }, actor)
    await expect(history.read({ target, snapshotId: snapshot.snapshotId, offset: 0, limit: 10, maxBytes: 1024 })).rejects.toMatchObject({ code: "INVALID_INPUT" })
    expect(await history.read({ target, snapshotId: snapshot.snapshotId, offset: 0, limit: 10, maxBytes: 30_000 })).toMatchObject({ publishing: document.publishing, variables: document.variables, total: 1, truncated: false })
  })
})
