import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { createNodeRuntime, type NodeRuntime } from "./runtime"
import { AuthService } from "./auth/service"
import { ProfileStore } from "./auth/profiles"

let root: string
let runtime: NodeRuntime | undefined
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "underleaf-runtime-"))
  const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({ version: 2, schemaRevision: 2, id: "native", title: "Local", content: [{ id: "p", type: "p", children: [{ text: "Preserved" }] }], createdAt: "2026-10-11", updatedAt: "2026-10-11" })
  await writeFile(path.join(root, "document.underleaf"), JSON.stringify(document))
})
afterEach(async () => { await runtime?.close(); runtime = undefined; await rm(root, { recursive: true, force: true }) })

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
  await expect(runtime.render.start({ target, format: "docx", operationId: "missing-fonts" })).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" })
  expect(reserve).not.toHaveBeenCalled()
})
