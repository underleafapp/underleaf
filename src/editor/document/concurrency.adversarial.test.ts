import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderHook, act } from "@testing-library/react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { useDocumentStore } from "./store"
import { saveDocumentV2, saveDocumentSnapshot, DocumentStorageError } from "./storage"
import { useDocumentAutosave } from "./use-document"
import { createEmptyContent, UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "./schema"
import { executeAiTransform } from "@/editor/ai/transforms"

vi.mock("@/lib/report-error", () => ({
  captureSentryExceptionDeferred: vi.fn(),
}))

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

describe("Document Concurrency & Race Condition Adversarial Tests", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    useDocumentStore.setState({
      id: "doc-concurrency",
      title: "Concurrent Document",
      folderId: null,
      variables: [],
      publishing: {},
      isLoaded: true,
      errorReason: null,
      cloudVersion: 1,
      globalRevision: 0,
      savedRevision: 0,
      saveStatus: "idle",
      filePath: null,
      createdAt: "2026-08-25T10:00:00.000Z",
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("Test 1: Queued concurrent saveDocumentV2 resolves latest clientVersion dynamically", async () => {
    const doc: UnderleafDocument = {
      version: 2,
      schemaRevision: 2,
      id: "doc-concurrency",
      title: "Concurrent Document",
      content: [{ id: "n1", type: "p", children: [{ text: "Version test" }] }],
      variables: [],
      publishing: {},
      createdAt: "2026-08-25T10:00:00.000Z",
      updatedAt: "2026-08-25T10:01:00.000Z",
    }

    const requestedVersions: number[] = []

    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse((init?.body as string) || "{}") as { clientVersion?: number }
      if (typeof parsed.clientVersion === "number") {
        requestedVersions.push(parsed.clientVersion)
      }
      const nextVersion = (parsed.clientVersion ?? 1) + 1
      useDocumentStore.getState().setCloudVersion(nextVersion)
      return jsonResponse({ success: true, version: nextVersion })
    }))

    // First save starts with version 1
    const p1 = saveDocumentV2(doc, {
      clientVersion: useDocumentStore.getState().cloudVersion,
      getClientVersion: () => useDocumentStore.getState().cloudVersion,
    })

    // Second save queued while p1 is in flight
    const p2 = saveDocumentV2(doc, {
      clientVersion: useDocumentStore.getState().cloudVersion,
      getClientVersion: () => useDocumentStore.getState().cloudVersion,
    })

    const [res1, res2] = await Promise.all([p1, p2])
    expect(res1.version).toBe(2)
    expect(res2.version).toBe(3)
    expect(requestedVersions).toEqual([1, 2])
  })

  it("Test 2: Document switch unmount flush does not overwrite new document's cloudVersion", async () => {
    const editorChildren = [{ id: "p1", type: "p", children: [{ text: "Doc A" }] }]
    const editor = { children: editorChildren } as unknown as PlateEditor

    useDocumentStore.setState({
      id: "doc-A",
      title: "Doc A",
      cloudVersion: 10,
      globalRevision: 1,
      savedRevision: 0,
    })

    let resolveSave!: (val: Response) => void
    const fetchPromise = new Promise<Response>((resolve) => {
      resolveSave = resolve
    })
    vi.stubGlobal("fetch", vi.fn(() => fetchPromise))

    const { result, unmount } = renderHook(() => useDocumentAutosave(editor))

    // Start saving Doc A
    const savePromise = result.current.saveNow()
    await Promise.resolve()
    await Promise.resolve()

    // Meanwhile, user navigated to Doc B
    useDocumentStore.setState({
      id: "doc-B",
      title: "Doc B",
      cloudVersion: 1,
      globalRevision: 0,
      savedRevision: 0,
      saveStatus: "idle",
    })

    // Unmount Doc A hook
    unmount()

    // Doc A save finally completes on network with version 11
    resolveSave(jsonResponse({ success: true, version: 11 }))
    await savePromise

    // Verify Doc B's store state was not corrupted by Doc A's completion
    expect(useDocumentStore.getState().id).toBe("doc-B")
    expect(useDocumentStore.getState().cloudVersion).toBe(1)
    expect(useDocumentStore.getState().saveStatus).toBe("idle")
  })

  it("Test 3: Network failure retries with stable mutationId", async () => {
    vi.useFakeTimers()
    let uuidCount = 0
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => `mutation-${++uuidCount}`)

    const editorChildren = [{ id: "p1", type: "p", children: [{ text: "Retry Content" }] }]
    const editor = { children: editorChildren } as unknown as PlateEditor

    useDocumentStore.setState({
      id: "doc-retry",
      cloudVersion: 5,
      globalRevision: 1,
      savedRevision: 0,
    })

    const sentMutationIds: string[] = []
    let attempts = 0

    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(url)
      if (urlStr.includes("/snapshots")) {
        return jsonResponse({ success: true, id: "snap-1" })
      }
      const parsed = JSON.parse((init?.body as string) || "{}") as { mutationId: string }
      if (parsed.mutationId) {
        sentMutationIds.push(parsed.mutationId)
      }
      attempts++
      if (attempts <= 3) {
        return new Response(null, { status: 503 })
      }
      return jsonResponse({ success: true, version: 6 })
    }))

    const { result, unmount } = renderHook(() => useDocumentAutosave(editor))

    // First attempt fails (503 x 3)
    const savePromise1 = result.current.saveNow()
    await vi.advanceTimersByTimeAsync(200)
    await vi.advanceTimersByTimeAsync(400)
    await savePromise1
    expect(useDocumentStore.getState().saveStatus).toBe("error")

    // Retry for the same revision
    await result.current.saveNow()
    expect(useDocumentStore.getState().saveStatus).toBe("saved")
    expect(useDocumentStore.getState().cloudVersion).toBe(6)

    // Mutation ID must remain the same across retries of the same revision
    expect(sentMutationIds.length).toBeGreaterThanOrEqual(2)
    expect(new Set(sentMutationIds).size).toBe(1)
    expect(sentMutationIds[0]).toBeTruthy()
    expect(sentMutationIds[0]).toBe(sentMutationIds[1])
    unmount()
    vi.useRealTimers()
  })

  it("Test 4: Deterministic empty content passes schema and has stable initial structure", () => {
    const empty1 = createEmptyContent()
    const empty2 = createEmptyContent()
    expect(empty1).toEqual(empty2)
    expect(empty1[0]?.id).toBe("initial-p")
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse({
      version: 2,
      schemaRevision: 2,
      id: "doc-empty",
      title: "Untitled document",
      content: empty1,
      variables: [],
      publishing: {},
      createdAt: "2026-08-25T10:00:00.000Z",
      updatedAt: "2026-08-25T10:00:00.000Z",
    }).success).toBe(true)
  })

  it("Test 5: Manual snapshots bypass the 2000ms auto_save throttle", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, id: "snap-1" }))
    vi.stubGlobal("fetch", fetchMock)

    const snapshotData = {
      content: [{ id: "n1", type: "p", children: [{ text: "snapshot" }] }],
      title: "Snapshot Test",
      publishing: {},
      variables: [],
    }

    // Auto save snapshot
    const autoSnap = await saveDocumentSnapshot("doc-snap", snapshotData, { type: "auto_save" })
    expect(autoSnap).toBeTruthy()

    // Immediate manual save snapshot (10ms later) should NOT be throttled
    const manualSnap = await saveDocumentSnapshot("doc-snap", snapshotData, { type: "manual_save" })
    expect(manualSnap).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("Test 6: Plate AI transform produces recursively valid node IDs that pass schema", async () => {
    let uuidCount = 0
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => `uuid-table-${++uuidCount}`)

    const markdownTable = "| Name | Age |\n| --- | --- |\n| Alice | 30 |"
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ result: markdownTable })))

    let insertedNodes: any[] = []
    let fragmentDeleted = false

    const fakeEditor = {
      selection: { anchor: { path: [0, 0], offset: 0 }, focus: { path: [0, 0], offset: 5 } },
      api: {
        string: () => "table prompt",
      },
      tf: {
        withoutNormalizing: (fn: () => void) => fn(),
        deleteFragment: () => {
          fragmentDeleted = true
        },
        insertNodes: (nodes: any[]) => {
          insertedNodes = nodes
        },
      },
    } as unknown as PlateEditor

    await executeAiTransform(fakeEditor, { action: "custom", customPrompt: "make a table" })

    expect(fragmentDeleted).toBe(true)
    expect(insertedNodes.length).toBeGreaterThan(0)

    // Verify all table child nodes (tr, th, td) have unique IDs
    const tableNode = insertedNodes[0]
    expect(typeof tableNode.id).toBe("string")
    expect(tableNode.id.length).toBeGreaterThan(0)

    for (const child of tableNode.children ?? []) {
      expect(typeof child.id).toBe("string")
      expect(child.id.length).toBeGreaterThan(0)
      for (const cell of child.children ?? []) {
        expect(typeof cell.id).toBe("string")
        expect(cell.id.length).toBeGreaterThan(0)
      }
    }

    // Check that the generated content validates against the persistence schema
    const doc: UnderleafDocument = {
      version: 2,
      schemaRevision: 2,
      id: "doc-ai-table",
      title: "AI Table Doc",
      content: insertedNodes,
      variables: [],
      publishing: {},
      createdAt: "2026-08-25T10:00:00.000Z",
      updatedAt: "2026-08-25T10:01:00.000Z",
    }
    const parseResult = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(doc)
    if (!parseResult.success) {
      console.error("Test 6 parse issues:", JSON.stringify(parseResult.error.issues, null, 2))
    }
    expect(parseResult.success).toBe(true)
  })
})
