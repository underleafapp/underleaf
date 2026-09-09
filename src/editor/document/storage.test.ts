import { describe, expect, it, vi } from "vitest"
import {
  loadDocumentSnapshots,
  loadDocumentV2,
  saveDocumentSnapshot,
  saveDocumentV2,
} from "./storage"

const document = {
  version: 2 as const,
  schemaRevision: 2 as const,
  id: "doc-1",
  title: "My document",
  content: [{ id: "n-1", type: "p", children: [{ text: "hello" }] }],
  variables: [],
  publishing: {},
  createdAt: "2026-08-25T10:00:00.000Z",
  updatedAt: "2026-08-25T10:00:00.000Z",
}

function jsonResponse(data: unknown, status = 200): Response {  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

describe("saveDocumentV2", () => {
  it("PUTs the full document incl. content and clientVersion", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ success: true, version: 7 }),
    )
    vi.stubGlobal("fetch", fetchMock)

    const { version } = await saveDocumentV2(document, { clientVersion: 3 })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, config] = fetchMock.mock.calls[0]
    expect(String(url)).toContain("/api/drafts/doc-1")
    expect(config?.method).toBe("PUT")
    const body = JSON.parse(config?.body as string)
    expect(body.version).toBe(2)
    expect(body.content[0].id).toBe("n-1")
    expect(body.clientVersion).toBe(3)
    expect(typeof body.mutationId).toBe("string")
    expect(version).toBe(7)
  })

  it("throws StorageError on 409 conflicts with the server message", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ error: "Version conflict", message: "modified by someone else" }, 409),
    ))

    await expect(saveDocumentV2(document)).rejects.toThrow(/modified by someone else/)
  })

  it("retries a transient PUT with the same mutation id", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ error: "temporary" }, 500))
      .mockResolvedValueOnce(jsonResponse({ success: true, version: 5, replayed: true }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(saveDocumentV2(document, {
      clientVersion: 4,
      mutationId: "mutation-retry-1",
    })).resolves.toEqual({ version: 5 })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(fetchMock.mock.calls[1]?.[1]?.body)
  })

  it("orders concurrent saves for the same document", async () => {
    let resolveFirst: ((response: Response) => void) | undefined
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveFirst = resolve }))
      .mockResolvedValueOnce(jsonResponse({ success: true, version: 5 }))
    vi.stubGlobal("fetch", fetchMock)

    const first = saveDocumentV2(document, { clientVersion: 3, mutationId: "ordered-first" })
    const second = saveDocumentV2(document, { clientVersion: 4, mutationId: "ordered-second" })
    await Promise.resolve()
    await Promise.resolve()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    resolveFirst?.(jsonResponse({ success: true, version: 4 }))
    await expect(first).resolves.toEqual({ version: 4 })
    await expect(second).resolves.toEqual({ version: 5 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe("loadDocumentV2", () => {
  it("parses a valid V2 payload and returns cloudVersion", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ ...document, _version: 11 }),
    ))

    const result = await loadDocumentV2("doc-1")
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.document.title).toBe("My document")
      expect(result.document.content[0].type).toBe("p")
      expect(result.cloudVersion).toBe(11)
    }
  })

  it("marks V1 Block[] payloads as legacy-format (hard break)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ title: "Old", blocks: [{ id: "b1", type: "section", data: {} }] }),
    ))

    const result = await loadDocumentV2("doc-1")
    expect(result).toEqual({ ok: false, reason: "legacy-format" })
  })

  it("returns not-found for 404", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(null, { status: 404 }),
    ))
    expect(await loadDocumentV2("missing")).toEqual({ ok: false, reason: "not-found" })
  })

  it("retries transient 404s when requested", async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(jsonResponse({ ...document, _version: 4 }))
    vi.stubGlobal("fetch", fetchMock)

    const promise = loadDocumentV2("doc-1", { retryNotFound: true })
    await vi.advanceTimersByTimeAsync(500)

    await expect(promise).resolves.toMatchObject({
      ok: true,
      cloudVersion: 4,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  it("rejects bodies that fail the schema", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ ...document, content: [{ type: "p", children: [{ text: "no id" }] }] }),
    ))
    const result = await loadDocumentV2("doc-1")
    expect(result).toEqual({ ok: false, reason: "invalid" })
  })

  it("does not load a document written by a newer schema revision", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ ...document, schemaRevision: 3, futureOnlyField: { retained: true } }),
    ))

    await expect(loadDocumentV2("doc-1")).resolves.toEqual({ ok: false, reason: "invalid" })
  })
})

describe("document version snapshots", () => {
  it("stores a Plate value directly in the snapshot payload", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ success: true }),
    )
    vi.stubGlobal("fetch", fetchMock)

    const content = [{ id: "node-1", type: "p", children: [{ text: "snapshot" }] }]
    const id = await saveDocumentSnapshot("doc-1", {
      content,
      title: "Document",
      publishing: {},
      variables: [],
    }, { type: "manual_save" })

    expect(id).toBeTruthy()
    const [, config] = fetchMock.mock.calls[0]
    const body = JSON.parse(config?.body as string)
    expect(body.data.content).toEqual(content)
    expect(body.data.blocks).toBeUndefined()
    expect(body.nodeCount).toBe(1)
  })

  it("loads and orders V2 snapshots without converting their content", async () => {
    const snapshots = [
      {
        id: "snap-1",
        draftId: "doc-1",
        timestamp: 100,
        title: "Document",
        nodeCount: 1,
        type: "auto_save",
        data: {
          content: [{ id: "node-1", type: "p", children: [{ text: "snapshot" }] }],
          title: "Document",
          publishing: {},
          variables: [],
        },
      },
    ]
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ snapshots }),
    ))

    expect(await loadDocumentSnapshots("doc-1")).toEqual(snapshots)
  })

  it("normalizes API snapshots containing null metadata into valid snapshots without null properties", async () => {
    const rawSnapshots = [
      {
        id: "snap-nulls",
        draftId: "doc-1",
        timestamp: 200,
        title: "Document",
        nodeCount: 1,
        type: "auto_save",
        label: null,
        agentSessionId: null,
        agentTurnIndex: null,
        parentSnapshotId: null,
        data: {
          content: [{ id: "node-1", type: "p", children: [{ text: "content" }] }],
          title: "Document",
          publishing: {},
          variables: [],
        },
      },
    ]
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ snapshots: rawSnapshots })))

    const loaded = await loadDocumentSnapshots("doc-1")
    expect(loaded).toHaveLength(1)
    expect(loaded[0]).toEqual({
      id: "snap-nulls",
      draftId: "doc-1",
      timestamp: 200,
      title: "Document",
      nodeCount: 1,
      type: "auto_save",
      data: {
        content: [{ id: "node-1", type: "p", children: [{ text: "content" }] }],
        title: "Document",
        publishing: {},
        variables: [],
      },
    })
    expect(loaded[0].label).toBeUndefined()
    expect(loaded[0].agentSessionId).toBeUndefined()
    expect(loaded[0].agentTurnIndex).toBeUndefined()
    expect(loaded[0].parentSnapshotId).toBeUndefined()
  })

  it("preserves labeled agent snapshot metadata when provided", async () => {
    const rawSnapshots = [
      {
        id: "snap-agent",
        draftId: "doc-1",
        timestamp: 300,
        title: "Agent snapshot",
        nodeCount: 1,
        type: "manual_save",
        label: "Before agent turn",
        agentSessionId: "session-123",
        agentTurnIndex: 0,
        parentSnapshotId: "snap-prev",
        data: {
          content: [{ id: "node-1", type: "p", children: [{ text: "content" }] }],
          title: "Agent snapshot",
          publishing: {},
          variables: [],
        },
      },
    ]
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ snapshots: rawSnapshots })))

    const loaded = await loadDocumentSnapshots("doc-1")
    expect(loaded).toHaveLength(1)
    expect(loaded[0].label).toBe("Before agent turn")
    expect(loaded[0].agentSessionId).toBe("session-123")
    expect(loaded[0].agentTurnIndex).toBe(0)
    expect(loaded[0].parentSnapshotId).toBe("snap-prev")
  })

  it("filters out corrupt or invalid snapshots while loading", async () => {
    const rawSnapshots = [
      {
        id: "",
        draftId: "doc-1",
        timestamp: 400,
        title: "Invalid ID",
        nodeCount: 1,
        type: "auto_save",
        data: { content: [], title: "t", publishing: {}, variables: [] },
      },
      {
        id: "snap-bad-type",
        draftId: "doc-1",
        timestamp: 401,
        title: "Bad Type",
        nodeCount: 1,
        type: "invalid_type",
        data: { content: [], title: "t", publishing: {}, variables: [] },
      },
      {
        id: "snap-bad-agent-turn",
        draftId: "doc-1",
        timestamp: 402,
        title: "Bad agent turn",
        nodeCount: 1,
        type: "auto_save",
        agentTurnIndex: "not-a-number",
        data: { content: [], title: "t", publishing: {}, variables: [] },
      },
      {
        id: "snap-bad-data",
        draftId: "doc-1",
        timestamp: 403,
        title: "Bad data schema",
        nodeCount: 1,
        type: "auto_save",
        data: { content: "not-an-array" },
      },
    ]
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ snapshots: rawSnapshots })))

    const loaded = await loadDocumentSnapshots("doc-1")
    expect(loaded).toEqual([])
  })
})
