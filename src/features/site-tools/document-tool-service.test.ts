import { beforeEach, describe, expect, it, vi } from "vitest"

import { applyNativeDocumentOperation, generateNativeDocumentOperation } from "@underleaf/document-core/operations"
import { createDocumentToolService } from "./service"
import type { DocumentToolPort, ToolDocumentSnapshot } from "./types"

const initialSnapshot: ToolDocumentSnapshot = {
  content: [{ id: "first", type: "p", children: [{ text: "Original" }] }],
  title: "Draft",
  publishing: {},
  variables: [],
}

function fixture(snapshot: ToolDocumentSnapshot = initialSnapshot) {
  const live = {
    documentId: "doc-1",
    revision: "rev-1",
    snapshot: structuredClone(snapshot),
    writable: true,
  }
  let revision = 1
  let previous: ToolDocumentSnapshot | null = null
  const port: DocumentToolPort = {
    read: () => structuredClone(live),
    apply: vi.fn((next: ToolDocumentSnapshot) => {
      previous = structuredClone(live.snapshot)
      live.snapshot = structuredClone(next)
      live.revision = `rev-${++revision}`
    }),
    save: vi.fn(async () => ({ success: true })),
    compile: vi.fn(async () => ({ success: true, diagnostics: [] })),
    undo(expectedRevision) {
      if (live.revision !== expectedRevision || !previous) return false
      live.snapshot = structuredClone(previous)
      live.revision = `rev-${++revision}`
      previous = null
      return true
    },
  }
  const request: {
    documentId: string
    expectedRevision: string
    operationId: string
    operations: Array<{ name: string; args: Record<string, unknown> }>
  } = {
    documentId: live.documentId,
    expectedRevision: live.revision,
    operationId: "operation-1",
    operations: [{ name: "setTitle", args: { title: "Changed" } }],
  }
  return { live, port, request }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => { resolve = accept })
  return { promise, resolve }
}

beforeEach(() => vi.restoreAllMocks())

describe("native document operations", () => {
  it("rejects prototype property names as operations", () => {
    for (const name of ["__proto__", "constructor", "toString"]) {
      expect(generateNativeDocumentOperation(name, {}, initialSnapshot).success).toBe(false)
    }
  })

  it("uses the full V2 validation boundary to catch descendant ID collisions", () => {
    const result = generateNativeDocumentOperation("insertNodes", {
      nodes: [{ id: "new", type: "p", children: [{ text: "duplicate", id: "first" }] }],
    }, initialSnapshot)
    expect(result.success).toBe(true)
    if (result.success) expect(applyNativeDocumentOperation(initialSnapshot, result.operation)).toMatchObject({ success: false })
  })
})

describe("guarded live document tool service", () => {
  it("rejects stale, wrong-document, and locked batches before applying", async () => {
    const { live, port, request } = fixture()
    const service = createDocumentToolService(port)
    expect((await service.execute("applyDocumentChanges", { ...request, operationId: "wrong", documentId: "other" })).error?.code).toBe("WRONG_DOCUMENT")
    expect((await service.execute("applyDocumentChanges", { ...request, operationId: "stale", expectedRevision: "old" })).error?.code).toBe("STALE_REVISION")
    live.writable = false
    expect((await service.execute("applyDocumentChanges", { ...request, operationId: "locked" })).error?.code).toBe("DOCUMENT_LOCKED")
    expect(port.apply).not.toHaveBeenCalled()
    service.dispose()
  })

  it("validates the whole batch before touching the editor when a later node has a descendant ID collision", async () => {
    const { port, request } = fixture()
    request.operations = [
      { name: "setTitle", args: { title: "Would be partial" } },
      { name: "insertNodes", args: { nodes: [{ id: "new", type: "p", children: [{ text: "collision", id: "first" }] }] } },
    ]
    const service = createDocumentToolService(port)
    const result = await service.execute("applyDocumentChanges", request)
    expect(result).toMatchObject({ success: false, error: { code: "INVALID_BATCH" } })
    expect(port.apply).not.toHaveBeenCalled()
    expect(port.save).not.toHaveBeenCalled()
    service.dispose()
  })

  it("deduplicates identical in-flight batches and rejects operation ID reuse", async () => {
    const { port, request } = fixture()
    const save = deferred<{ success: boolean }>()
    port.save = vi.fn(() => save.promise)
    const service = createDocumentToolService(port)
    const first = service.execute("applyDocumentChanges", request)
    await Promise.resolve()
    const replay = service.execute("applyDocumentChanges", request)
    const reused = await service.execute("applyDocumentChanges", {
      ...request,
      operations: [{ name: "setTitle", args: { title: "Different payload" } }],
    })
    expect(reused.error?.code).toBe("OPERATION_ID_REUSED")
    expect(port.apply).toHaveBeenCalledTimes(1)
    save.resolve({ success: true })
    const [result, replayed] = await Promise.all([first, replay])
    expect(replayed).toEqual(result)
    expect(result).toMatchObject({ success: true, applied: true, saved: true })
    service.dispose()
  })

  it("reports save failure separately and does not reapply the cached operation", async () => {
    const { port, request } = fixture()
    port.save = vi.fn(async () => ({ success: false }))
    const service = createDocumentToolService(port)
    const first = await service.execute("applyDocumentChanges", request)
    const replay = await service.execute("applyDocumentChanges", request)
    expect(first).toMatchObject({ success: false, applied: true, saved: false })
    expect(replay).toEqual(first)
    expect(port.apply).toHaveBeenCalledTimes(1)
    service.dispose()
  })

  it("keeps applied edits when cancellation interrupts the save barrier", async () => {
    const { live, port, request } = fixture()
    const save = deferred<{ success: boolean }>()
    port.save = vi.fn(() => save.promise)
    const service = createDocumentToolService(port)
    const controller = new AbortController()
    const pending = service.execute("applyDocumentChanges", request, controller.signal)
    await Promise.resolve()
    expect(port.apply).toHaveBeenCalledTimes(1)
    controller.abort()
    const result = await pending
    expect(result).toMatchObject({ success: false, applied: true, saved: false, error: { code: "CANCELLED_AFTER_APPLY" } })
    expect(live.snapshot.title).toBe("Changed")
    save.resolve({ success: true })
    service.dispose()
  })

  it("rejects save verification after navigation without claiming the new document was saved", async () => {
    const { live, port, request } = fixture()
    port.save = vi.fn(async () => {
      live.documentId = "doc-2"
      return { success: true }
    })
    const service = createDocumentToolService(port)
    const result = await service.execute("applyDocumentChanges", request)
    expect(result).toMatchObject({ success: false, applied: true, saved: false, error: { code: "DOCUMENT_CHANGED_DURING_SAVE" } })
    service.dispose()
  })

  it("rejects compile output when the live document changes before completion", async () => {
    const { live, port } = fixture()
    const compile = deferred<{ success: boolean; diagnostics: string[] }>()
    port.compile = vi.fn(() => compile.promise)
    const service = createDocumentToolService(port)
    const pending = service.execute("compileDocument", {})
    await Promise.resolve()
    live.snapshot.title = "Changed during compile"
    live.revision = "rev-2"
    compile.resolve({ success: true, diagnostics: ["done"] })
    expect(await pending).toMatchObject({ success: false, error: { code: "STALE_COMPILE" } })
    service.dispose()
  })

  it("keeps the running activity visible when a short read finishes during compilation", async () => {
    const { port } = fixture()
    const compile = deferred<{ success: boolean; diagnostics: string[] }>()
    port.compile = vi.fn(() => compile.promise)
    const service = createDocumentToolService(port)
    const pending = service.execute("compileDocument", {})
    await Promise.resolve()
    await service.execute("getDocumentContext", {})
    expect(service.getActivity()).toMatchObject({ toolName: "compileDocument", status: "running" })
    compile.resolve({ success: true, diagnostics: [] })
    await pending
    service.dispose()
  })

  it("keeps undo discoverable when an edit finishes while another tool is running", async () => {
    const { port, request } = fixture()
    const save = deferred<{ success: boolean }>()
    const compile = deferred<{ success: boolean; diagnostics: string[] }>()
    port.save = vi.fn(() => save.promise)
    port.compile = vi.fn(() => compile.promise)
    const service = createDocumentToolService(port)
    const editing = service.execute("applyDocumentChanges", request)
    await Promise.resolve()
    const compiling = service.execute("compileDocument", {})
    save.resolve({ success: true })
    const edited = await editing
    expect(service.getActivity()).toMatchObject({ status: "running", appliedRevision: edited.appliedRevision })
    compile.resolve({ success: true, diagnostics: [] })
    await compiling
    expect(service.getActivity()?.appliedRevision).toBe(edited.appliedRevision)
    service.dispose()
  })

  it("bounds passthrough publishing metadata and detects reused revision collisions", async () => {
    const { live, port } = fixture({ ...initialSnapshot, publishing: { arbitrary: "x".repeat(100_000) } })
    const service = createDocumentToolService(port)
    const context = await service.execute("getDocumentContext", {})
    expect(context.publishingTruncated).toBe(true)
    expect(JSON.stringify(context.publishing).length).toBeLessThan(5_000)
    live.snapshot.title = "Different content with the same revision"
    expect((await service.execute("getDocumentContext", {})).error?.code).toBe("REVISION_COLLISION")
    service.dispose()
  })

  it("requires a real save barrier even when the batch does not change content", async () => {
    const { port, request } = fixture()
    request.operations = [{ name: "setTitle", args: { title: "Draft" } }]
    const service = createDocumentToolService(port)
    expect(await service.execute("applyDocumentChanges", request)).toMatchObject({ success: true, applied: false, saved: true })
    expect(port.save).toHaveBeenCalledTimes(1)
    service.dispose()
  })

  it("refuses guarded undo after a newer user edit", async () => {
    const { live, port, request } = fixture()
    const service = createDocumentToolService(port)
    const applied = await service.execute("applyDocumentChanges", request)
    live.snapshot.title = "A newer user change"
    live.revision = "rev-user"
    const undone = await service.execute("undoDocumentChanges", { expectedAppliedRevision: applied.appliedRevision })
    expect(undone.error?.code).toBe("UNDO_STALE")
    expect(live.snapshot.title).toBe("A newer user change")
    service.dispose()
  })
})
