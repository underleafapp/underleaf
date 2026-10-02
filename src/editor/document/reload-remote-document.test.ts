import { beforeEach, expect, it } from "vitest"
import { createPlateEditor } from "platejs/react"
import { applyAgentSnapshot } from "./apply-agent-snapshot"
import { resetDocumentStore, useDocumentStore } from "./store"
import { reloadRemoteDocument } from "./reload-remote-document"
import type { UnderleafDocument } from "./schema"

beforeEach(resetDocumentStore)
it("remote reload clears content and metadata undo and detaches the remote value", async () => {
  const editor = createPlateEditor({ value: [{ id: "local", type: "p", children: [{ text: "local" }] }] })
  const remote: UnderleafDocument = {
    version: 2, schemaRevision: 2, id: "A", title: "remote",
    content: [{ id: "remote", type: "p", children: [{ text: "remote" }] }],
    publishing: { fontSize: "12pt" }, variables: [],
    createdAt: "2026-10-02T00:00:00Z", updatedAt: "2026-10-02T00:00:00Z",
  }
  applyAgentSnapshot(editor, { ...remote, title: "local title" })
  expect(editor.history.undos.length).toBeGreaterThan(0)
  reloadRemoteDocument(editor, remote, 8)
  expect(editor.history.undos).toEqual([])
  expect(editor.history.redos).toEqual([])
  editor.undo(); editor.redo()
  expect(editor.children).toEqual(remote.content)
  expect(useDocumentStore.getState()).toMatchObject({ title: "remote", cloudVersion: 8, saveStatus: "saved" })
  remote.content[0].children[0].text = "later mutation"
  expect(JSON.stringify(editor.children)).not.toContain("later mutation")
  await Promise.resolve()
  expect(useDocumentStore.getState().isApplyingRemote).toBe(false)
})
