import { describe, expect, it, vi } from "vitest"
import { RemoteRefreshController, type RefreshState, type RemoteRefreshPort } from "./remote-refresh"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "./schema"

const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({ version: 2, schemaRevision: 2, id: "draft", title: "Remote", content: [{ id: "p", type: "p", children: [{ text: "Remote" }] }], createdAt: "2026-10-11", updatedAt: "2026-10-11" })
function setup() {
  const state: RefreshState = { documentId: "draft", version: 1, revision: 1, savedRevision: 1, saving: false, composing: false, locked: false }
  const port: RemoteRefreshPort = { state: () => state, load: vi.fn().mockResolvedValue({ document, version: 2 }), apply: vi.fn(), conflict: vi.fn(), unavailable: vi.fn(), restored: vi.fn() }
  return { state, port, refresh: new RemoteRefreshController("draft", port) }
}
describe("remote document refresh", () => {
  it("applies a committed version to a clean editor", async () => {
    const { refresh, port } = setup()
    refresh.request(2); await refresh.flush()
    expect(port.apply).toHaveBeenCalledWith(document, 2)
    await refresh.flush(); expect(port.load).toHaveBeenCalledTimes(1)
  })
  it("preserves typing that starts while the remote document is loading", async () => {
    const { refresh, port, state } = setup()
    port.load = vi.fn(async () => { state.revision++; return { document, version: 2 } })
    refresh.request(2); await refresh.flush()
    expect(port.apply).not.toHaveBeenCalled()
    expect(port.conflict).toHaveBeenCalledWith(document, 2)
  })
  it.each(["saving", "composing", "locked"] as const)("defers refresh during %s and keeps the pending version", async key => {
    const { refresh, port, state } = setup()
    state[key] = true; refresh.request(2); await refresh.flush()
    expect(port.load).not.toHaveBeenCalled()
    state[key] = false; await refresh.flush()
    expect(port.apply).toHaveBeenCalledTimes(1)
  })
  it("does not hydrate a different document after a switch during loading", async () => {
    const { refresh, port, state } = setup()
    port.load = vi.fn(async () => { state.documentId = "another"; return { document, version: 2 } })
    refresh.request(2); await refresh.flush()
    expect(port.apply).not.toHaveBeenCalled(); expect(port.conflict).not.toHaveBeenCalled()
  })
  it("retains a request when a replica is stale or fails, then retries", async () => {
    const { refresh, port } = setup()
    const load = vi.fn().mockResolvedValueOnce({ document, version: 1 }).mockResolvedValueOnce({ document, version: 2 })
    port.load = load
    refresh.request(2); await expect(refresh.flush()).rejects.toThrow("latest")
    await refresh.flush(); expect(port.apply).toHaveBeenCalledWith(document, 2)
  })
  it("resynchronizes an expired cursor without inventing a new server version", async () => {
    const { refresh, port } = setup()
    port.load = vi.fn().mockResolvedValue({ document, version: 1 })
    refresh.invalidate(); await refresh.flush()
    expect(port.load).toHaveBeenCalledWith("draft", 1, undefined)
    expect(port.apply).not.toHaveBeenCalled()
  })
  it("quarantines an authoritative missing target after its feed tombstone expires", async () => {
    const { refresh, port, state } = setup()
    state.revision++
    port.load = vi.fn().mockResolvedValue(null)
    refresh.invalidate(); await refresh.flush(); await refresh.flush()
    expect(port.unavailable).toHaveBeenCalledWith("draft", "deleted")
    expect(port.apply).not.toHaveBeenCalled(); expect(port.conflict).not.toHaveBeenCalled()
    expect(port.load).toHaveBeenCalledTimes(1)
  })
  it("blocks a deleted target while saving without replacing content", async () => {
    const { refresh, port, state } = setup()
    state.saving = true; refresh.markUnavailable("deleted"); await refresh.flush()
    state.saving = false; await refresh.flush()
    expect(port.unavailable).toHaveBeenCalledWith("draft", "deleted"); expect(port.apply).not.toHaveBeenCalled()
  })
  it("discards pending reads after deletion, including an in-flight response", async () => {
    const { refresh, port } = setup()
    port.load = vi.fn(async () => { refresh.markUnavailable("deleted"); return { document, version: 2 } })
    refresh.request(2); refresh.invalidate(); await refresh.flush()
    expect(port.apply).not.toHaveBeenCalled()
    await refresh.flush(); await refresh.flush()
    expect(port.unavailable).toHaveBeenCalledTimes(1)
    expect(port.load).toHaveBeenCalledTimes(1)
  })
  it("preserves a trashed target until a restore event reconciles its current version", async () => {
    const { refresh, port } = setup()
    refresh.markUnavailable("trashed")
    refresh.request(2); refresh.invalidate(); await refresh.flush()
    expect(port.unavailable).toHaveBeenCalledWith("draft", "trashed")
    expect(port.load).not.toHaveBeenCalled()
    refresh.markRestored(); await refresh.flush()
    expect(port.apply).toHaveBeenCalledWith(document, 2)
    expect(port.restored).toHaveBeenCalledWith("draft")
  })
  it("keeps restore pending through a failed authoritative read", async () => {
    const { refresh, port } = setup()
    port.load = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({ document, version: 2 })
    refresh.markUnavailable("trashed"); refresh.markRestored()
    await expect(refresh.flush()).rejects.toThrow("Offline")
    expect(port.restored).not.toHaveBeenCalled()
    await refresh.flush()
    expect(port.apply).toHaveBeenCalledWith(document, 2)
    expect(port.restored).toHaveBeenCalledTimes(1)
  })
})
