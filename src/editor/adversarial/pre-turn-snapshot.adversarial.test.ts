import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { saveDocumentSnapshot, loadDocumentSnapshots } from "../document/storage"
import { createDocumentDiff } from "../document/diff"
import type { DocumentSnapshotData } from "../document/storage"
import { useDocumentStore, resetDocumentStore } from "../document/store"

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

function makeDocData(overrides: Partial<DocumentSnapshotData> = {}): DocumentSnapshotData {
  return {
    title: "Quantum Computing Overview",
    content: [
      { id: "h1", type: "h1", children: [{ text: "Introduction" }] },
      { id: "p1", type: "p", children: [{ text: "Qubits exhibit superposition and entanglement." }] },
      { id: "eq1", type: "equation", texExpression: "|\\psi\\rangle = \\alpha|0\\rangle + \\beta|1\\rangle", children: [{ text: "" }] },
    ],
    publishing: { fontFamily: "inter" },
    variables: [{ key: "author", value: "Dr. Smith" }],
    ...overrides,
  }
}

describe("Pre-Turn Snapshot & Diff Adversarial Tests", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    resetDocumentStore()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("survives 401 unauthenticated, 429 rate limit, and 500 server errors gracefully", async () => {
    // 401 Unauthorized
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: "Authentication required" }, 401)))
    const res401 = await saveDocumentSnapshot("draft-cloud", makeDocData(), {
      type: "manual_save",
      label: "Before AI: Turn 1",
    })
    expect(res401).toBe("")

    // 429 Too Many Requests
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: "Rate limit exceeded" }, 429)))
    const res429 = await saveDocumentSnapshot("draft-cloud", makeDocData(), {
      type: "manual_save",
      label: "Before AI: Turn 2",
    })
    expect(res429).toBe("")

    // 500 Server Error
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: "Internal Server Error" }, 500)))
    const res500 = await saveDocumentSnapshot("draft-cloud", makeDocData(), {
      type: "manual_save",
      label: "Before AI: Turn 3",
    })
    expect(res500).toBe("")

    // Network disconnection (fetch throws)
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")))
    const resNetwork = await saveDocumentSnapshot("draft-cloud", makeDocData(), {
      type: "manual_save",
      label: "Before AI: Turn 4",
    })
    expect(resNetwork).toBe("")
  })

  it("handles high-concurrency manual_save snapshot bursts without dropping or corruption", async () => {
    let uuidCounter = 0
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => `uuid-${++uuidCounter}` as any)

    const savedSnapshots: any[] = []
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body))
      savedSnapshots.push(parsed)
      return Promise.resolve(jsonResponse({ success: true }))
    })
    vi.stubGlobal("fetch", fetchMock)

    // Fire 8 concurrent pre-turn snapshot requests (simulating rapid queued actions or tabs)
    const promises = Array.from({ length: 8 }).map((_, i) =>
      saveDocumentSnapshot(
        "draft-concurrent",
        makeDocData({ title: `Doc Version ${i}` }),
        {
          type: "manual_save",
          label: `Before AI: Action ${i}`,
          agentSessionId: `session-${i}`,
          agentTurnIndex: i,
        },
      ),
    )

    const results = await Promise.all(promises)

    // All manual_save snapshots should succeed and have distinct IDs
    expect(results.every((id) => typeof id === "string" && id.length > 0)).toBe(true)
    const uniqueIds = new Set(results)
    expect(uniqueIds.size).toBe(8)
    expect(savedSnapshots.length).toBe(8)
    expect(savedSnapshots[0].type).toBe("manual_save")
    expect(savedSnapshots[0].agentSessionId).toBe("session-0")
  })

  it("calculates exact granular diff between pre-turn baseline and AI mutated document", () => {
    const baseline = makeDocData()

    // Agent executes edits: modifies p1, adds p2, removes eq1, modifies title and publishing
    const mutated = makeDocData({
      title: "Quantum Information Theory",
      publishing: { fontFamily: "libertine", documentType: "report" },
      content: [
        { id: "h1", type: "h1", children: [{ text: "Introduction" }] },
        { id: "p1", type: "p", children: [{ text: "Qubits exhibit quantum entanglement and decoherence." }] },
        { id: "p2", type: "p", children: [{ text: "A new section added by the AI." }] },
      ],
    })

    const diff = createDocumentDiff(mutated, baseline)

    expect(diff.valid).toBe(true)
    expect(diff.hasChanges).toBe(true)
    expect(diff.summary.added).toBe(1) // p2
    expect(diff.summary.removed).toBe(1) // eq1
    expect(diff.summary.modified).toBe(1) // p1

    // Metadata diffs
    const titleChange = diff.metadataChanges.find((m) => m.field === "title")
    expect(titleChange).toBeDefined()
    expect(titleChange?.oldValue).toBe("Quantum Computing Overview")
    expect(titleChange?.newValue).toBe("Quantum Information Theory")

    const publishingChange = diff.metadataChanges.find((m) => m.field === "publishing")
    expect(publishingChange).toBeDefined()

    // Undo scenario: Reverting back to baseline yields no diff
    const undoneDiff = createDocumentDiff(baseline, baseline)
    expect(undoneDiff.valid).toBe(true)
    expect(undoneDiff.hasChanges).toBe(false)
    expect(undoneDiff.summary.added).toBe(0)
    expect(undoneDiff.summary.removed).toBe(0)
    expect(undoneDiff.summary.modified).toBe(0)
  })

  it("strictly rejects malformed payloads and filters corrupted remote snapshots", async () => {
    // Malformed snapshot data (missing required node fields)
    const malformedData = {
      title: "Corrupted",
      content: [{ invalid: "no type or children" }],
    } as any

    const snapId = await saveDocumentSnapshot("draft-cloud", malformedData)
    expect(snapId).toBe("")

    // Remote snapshot list containing both valid and corrupt records
    const validSnap = {
      id: "snap-valid",
      draftId: "draft-cloud",
      timestamp: 1700000000000,
      title: "Valid Snapshot",
      nodeCount: 1,
      type: "manual_save",
      label: "Before AI: Fix title",
      agentSessionId: "session-xyz",
      agentTurnIndex: 1,
      data: {
        content: [{ id: "p1", type: "p", children: [{ text: "Valid" }] }],
        title: "Valid Snapshot",
        publishing: {},
        variables: [],
      },
    }

    const corruptSnap = {
      id: "snap-corrupt",
      draftId: "draft-cloud",
      timestamp: 1600000000000,
      title: "Corrupt",
      nodeCount: 0,
      type: "invalid_type", // invalid type
      data: null,
    }

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          snapshots: [validSnap, corruptSnap],
        }),
      ),
    )

    const loaded = await loadDocumentSnapshots("draft-cloud")
    expect(loaded.length).toBe(1)
    expect(loaded[0].id).toBe("snap-valid")
    expect(loaded[0].label).toBe("Before AI: Fix title")
    expect(loaded[0].agentSessionId).toBe("session-xyz")
    expect(loaded[0].agentTurnIndex).toBe(1)
  })
})
