import { afterEach, beforeEach, expect, it } from "vitest"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { createDocumentOperationService } from "@underleaf/application-core/operations"
import { AuthService } from "../auth/service"
import { ProfileStore } from "../auth/profiles"
import { LocalDocumentRepository } from "../documents/local-repository"
import { LocalTemplateStore } from "./local-store"
import { TemplateService } from "./service"

let root: string
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), "underleaf-local-templates-")) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

function service() {
  const auth = new AuthService({ profiles: new ProfileStore(path.join(root, "state")) })
  const operations = createDocumentOperationService({ repository: new LocalDocumentRepository(root) })
  return new TemplateService(auth, operations, new LocalTemplateStore(path.join(root, "state", "templates")))
}
const actor = { source: "cli" as const }
const definition = { title: "Lab report", description: "Weekly", state: { title: "Lab report", content: [{ id: "h", type: "h1", children: [{ text: "Aim" }] }], publishing: {}, variables: [] } }

it("saves, lists, reads and deletes templates without an account", async () => {
  const templates = service()
  const saved = await templates.save({ profile: "local", templateId: "lab", operationId: "save-1", definition }, actor)
  expect(saved).toMatchObject({ id: "lab", title: "Lab report", visibility: "personal" })
  expect(await templates.save({ profile: "local", templateId: "lab", operationId: "save-1", definition }, actor)).toEqual(saved)
  await expect(templates.save({ profile: "local", templateId: "lab", operationId: "save-2", definition }, actor)).rejects.toMatchObject({ code: "CONFLICT" })
  expect((await templates.list({ profile: "local", limit: 10 })).templates.map((template) => template.id)).toEqual(["lab"])
  const read = await templates.read({ profile: "local", templateId: "lab" })
  expect(read.definition.state.content).toEqual(definition.state.content)
  await expect(templates.publish({ profile: "local", templateId: "lab", operationId: "publish", expectedRevision: saved.revision }, actor)).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" })
  await templates.delete({ profile: "local", templateId: "lab", operationId: "delete", expectedRevision: saved.revision }, actor)
  expect((await templates.list({ profile: "local", limit: 10 })).templates).toEqual([])
})

it("reserves the local profile name", async () => {
  await expect(new ProfileStore(path.join(root, "state")).save({ name: "local", apiUrl: "https://underleaf.xyz" })).rejects.toMatchObject({ code: "INVALID_INPUT" })
})
