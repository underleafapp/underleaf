import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { LocalLifecycle } from "./local-lifecycle"
import { LocalDocumentRepository } from "./local-repository"

let root: string
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), "underleaf-lifecycle-")) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })
const actor = { source: "cli" as const }
async function fixture() {
  const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({ version: 2, schemaRevision: 2, id: "native", title: "Résumé 文档", content: [{ id: "p", type: "p", children: [{ text: "Original" }] }], publishing: { fontFamily: "inter" }, variables: [{ key: "author", value: "Ayush" }], createdAt: "2026-10-11", updatedAt: "2026-10-11" })
  const lifecycle = new LocalLifecycle(root)
  const created = await lifecycle.create({ scope: { kind: "local", rootPath: root }, document, operationId: "create", actor })
  if (created.target.kind !== "local") throw new Error("Expected local fixture")
  const repository = new LocalDocumentRepository(root)
  const current = await repository.read(created.target)
  if (current.kind !== "found") throw new Error("Could not read fixture")
  return { lifecycle, repository, document, created, target: created.target, expectedRevision: { fileDigest: current.snapshot.fileDigest } }
}

describe("portable document lifecycle", () => {
  it("creates native files and replays without overwriting later user edits", async () => {
    const { lifecycle, created, target, document } = await fixture()
    await writeFile(target.path, JSON.stringify({ ...document, title: "Edited later" }))
    expect(await lifecycle.create({ scope: { kind: "local", rootPath: root }, document, operationId: "create", actor })).toEqual(created)
    expect(JSON.parse(await readFile(target.path, "utf8")).title).toBe("Edited later")
    await expect(lifecycle.create({ scope: { kind: "local", rootPath: root }, document: { ...document, title: "Résumé 文档", variables: [] }, operationId: "create", actor })).rejects.toMatchObject({ code: "OPERATION_ID_REUSED" })
  })
  it("duplicates unique native IDs, retains variables, and replays after source edits", async () => {
    const { lifecycle, target, expectedRevision } = await fixture()
    const request = { target, expectedRevision, operationId: "duplicate", actor }
    const result = await lifecycle.duplicate(request)
    if (result.target.kind !== "local") throw new Error("Expected local copy")
    const copy = UNDERLEAF_DOCUMENT_SCHEMA.parse(JSON.parse(await readFile(result.target.path, "utf8")))
    expect(copy.content[0].id).not.toBe("p")
    expect(copy.variables).toEqual([{ key: "author", value: "Ayush" }])
    await lifecycle.rename({ target, expectedRevision, operationId: "rename", title: "Source changed", actor })
    expect(await lifecycle.duplicate(request)).toEqual(result)
  })
  it("persists flags, rejects stale changes, and restores a trashed document", async () => {
    const { lifecycle, target, repository, expectedRevision } = await fixture()
    await lifecycle.trash({ target, expectedRevision, operationId: "trash", actor })
    expect((await lifecycle.list({ scope: { kind: "local", rootPath: "." }, limit: 10 }, actor)).documents).toEqual([])
    expect((await lifecycle.list({ scope: { kind: "local", rootPath: "." }, limit: 10, includeTrashed: true }, actor)).documents).toMatchObject([{ trashed: true }])
    await expect(lifecycle.restore({ target, expectedRevision, operationId: "restore-stale", actor })).rejects.toMatchObject({ code: "STALE_REVISION" })
    const current = await repository.read(target)
    if (current.kind !== "found") throw new Error("Expected trashed file")
    await lifecycle.restore({ target, expectedRevision: { fileDigest: current.snapshot.fileDigest }, operationId: "restore", actor })
    expect((await lifecycle.list({ scope: { kind: "local", rootPath: "." }, limit: 10 }, actor)).documents).toMatchObject([{ trashed: false }])
  })
  it("recovers deletion receipts with the document absent", async () => {
    const { lifecycle, target, expectedRevision } = await fixture()
    const request = { target, expectedRevision, operationId: "delete", actor }
    const result = await lifecycle.delete(request)
    const journalDirectory = path.join(root, `.${path.basename(target.path)}.lifecycle`)
    for (const name of await readdir(journalDirectory)) {
      const file = path.join(journalDirectory, name)
      const intent = JSON.parse(await readFile(file, "utf8"))
      if (!intent.deleted) continue
      intent.committed = false
      await writeFile(file, JSON.stringify(intent))
    }
    expect(await lifecycle.delete(request)).toEqual(result)
    expect(await lifecycle.findMutationReceipt(target, "delete")).toMatchObject({ result })
    await expect(readFile(target.path)).rejects.toMatchObject({ code: "ENOENT" })
  })
})
