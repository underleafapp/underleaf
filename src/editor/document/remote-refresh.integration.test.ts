import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createPlateEditor } from "platejs/react"
import { ParagraphPlugin } from "platejs/react"
import { RemoteRefreshController } from "./remote-refresh"
import { reloadRemoteDocument } from "./reload-remote-document"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "./schema"
import { resetDocumentStore, useDocumentStore } from "./store"
import { createDocumentConflict } from "./document-conflict"
import { awaitDocumentSaveBarrier } from "./document-save-barrier"

beforeEach(() => {
  resetDocumentStore()
  useDocumentStore.setState({ id: "draft", title: "Original", isLoaded: true, cloudVersion: 1, globalRevision: 1, savedRevision: 1, saveStatus: "saved" })
})
afterEach(() => resetDocumentStore())
const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({ version: 2, schemaRevision: 2, id: "draft", title: "Updated by Codex", content: [{ id: "added", type: "p", children: [{ text: "New section" }] }, { id: "stable", type: "p", children: [{ text: "Changed remotely" }] }], publishing: { fontFamily: "inter" }, variables: [{ key: "author", value: "Codex" }], createdAt: "2026-10-11", updatedAt: "2026-10-11" })
function fixture(load: () => Promise<{ document: typeof document; version: number }>) {
  const editor = createPlateEditor({ plugins: [ParagraphPlugin], value: [{ id: "stable", type: "p", children: [{ text: "Original" }] }] })
  editor.tf.select({ anchor: { path: [0, 0], offset: 3 }, focus: { path: [0, 0], offset: 3 } })
  const refresh = new RemoteRefreshController("draft", {
    state: () => { const state = useDocumentStore.getState(); return { documentId: state.id, version: state.cloudVersion ?? 0, revision: state.globalRevision, savedRevision: state.savedRevision, saving: false, composing: false, locked: false } },
    load,
    apply: (remote, version) => reloadRemoteDocument(editor, remote, version, { preserveSelection: true }),
    conflict: (remote, version) => useDocumentStore.getState().setDocumentConflict(createDocumentConflict({ local: { ...document, title: "Local", content: editor.children }, localRevision: useDocumentStore.getState().globalRevision, expectedVersion: 1, remote, remoteVersion: version, source: "agent" })),
    unavailable: (_id, reason) => { useDocumentStore.getState().setRemoteAvailability(reason); useDocumentStore.getState().setSaveStatus("conflict") },
    restored: () => useDocumentStore.getState().setRemoteAvailability("available"),
  })
  return { editor, refresh }
}
describe("remote refresh with a real Plate editor", () => {
  it("hydrates native state, keeps selection by ID, and acknowledges the remote revision", async () => {
    const { editor, refresh } = fixture(async () => ({ document, version: 2 }))
    editor.tf.insertText("temporary")
    refresh.request(2); await refresh.flush()
    expect(editor.children).toEqual(document.content)
    expect(editor.selection?.anchor.path).toEqual([1, 0])
    expect(editor.history.undos).toEqual([])
    expect(useDocumentStore.getState()).toMatchObject({ title: document.title, variables: document.variables, publishing: document.publishing, cloudVersion: 2, savedRevision: 2, globalRevision: 2, saveStatus: "saved" })
  })
  it("keeps typing that occurs during the network read and exposes both native versions", async () => {
    let finish: (value: { document: typeof document; version: number }) => void = () => { throw new Error("Read not initialized") }
    const { editor, refresh } = fixture(() => new Promise(resolve => { finish = resolve }))
    refresh.request(2)
    const pending = refresh.flush()
    editor.tf.insertText(" typing")
    useDocumentStore.setState({ globalRevision: 2 })
    finish({ document, version: 2 })
    await pending
    expect(editor.children[0].id).toBe("stable")
    expect(useDocumentStore.getState().cloudVersion).toBe(1)
    expect(useDocumentStore.getState().documentConflict).toMatchObject({ remote: { title: document.title }, remoteVersion: 2 })
  })
  it.each(["trashed", "deleted"] as const)("keeps the open native value recoverable and prevents saves after %s", async reason => {
    const load = vi.fn(async () => ({ document, version: 2 }))
    const { editor, refresh } = fixture(load)
    editor.tf.insertText(" preserved local text")
    const local = structuredClone(editor.children)
    refresh.markUnavailable(reason)
    refresh.request(2); await refresh.flush()
    const save = vi.fn()
    expect(await awaitDocumentSaveBarrier("draft", save)).toEqual({ success: false, version: 1 })
    expect(save).not.toHaveBeenCalled()
    expect(load).not.toHaveBeenCalled()
    expect(editor.children).toEqual(local)
    expect(useDocumentStore.getState()).toMatchObject({ remoteAvailability: reason, saveStatus: "conflict", errorReason: null })
  })
})
